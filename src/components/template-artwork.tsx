import type { CSSProperties } from "react";
import { Camera, CarFront, Compass, House, Package, PawPrint, Sparkles } from "lucide-react";
import { IndustryMark } from "./industry-mark";
import type { TemplateDesign } from "../domain/template-design";

// Original InstantQuote CSS compositions. Icons come from the pinned Lucide package (ISC).
const icons = { cleaning: Sparkles, auto: CarFront, property: House, events: Camera, studio: Compass, logistics: Package, pets: PawPrint };

export function TemplateArtwork({ design, thumbnail = false, industryId }: {
  design: TemplateDesign; thumbnail?: boolean; industryId?: string;
}) {
  if (design.artwork === "wedding-colonnade" || design.artwork === "clearstone-patio") return <div aria-hidden="true" className="template-artwork template-photo"
    data-artwork={design.artwork} data-frame={design.frame}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={`/templates/${design.artwork}-small.webp`}
      srcSet={thumbnail ? undefined : `/templates/${design.artwork}-small.webp 640w, /templates/${design.artwork}.webp 1360w`}
      sizes={thumbnail ? undefined : "(max-width: 700px) 100vw, 62vw"}
      width={1360} height={907} alt="" loading={thumbnail ? "lazy" : undefined} decoding="async" />
  </div>;
  const Icon = icons[design.artwork];
  return <div aria-hidden="true" className="template-artwork" data-artwork={design.artwork} data-frame={design.frame} data-gallery-mark={Boolean(industryId)}
    style={{ "--art-accent": design.accent } as CSSProperties}>
    <span className="template-artwork-block" />
    <span className="template-artwork-mark">{industryId ? <IndustryMark industryId={industryId} /> : <Icon strokeWidth={1.35} />}</span>
    <span className="template-artwork-lines" />
  </div>;
}
