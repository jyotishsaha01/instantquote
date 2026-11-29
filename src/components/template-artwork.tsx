import type { CSSProperties } from "react";
import { Camera, CarFront, Compass, House, Package, PawPrint, Sparkles } from "lucide-react";
import type { TemplateDesign } from "../domain/template-design";

// Original InstantQuote CSS compositions. Icons come from the pinned Lucide package (ISC).
const icons = { cleaning: Sparkles, auto: CarFront, property: House, events: Camera, studio: Compass, logistics: Package, pets: PawPrint };

export function TemplateArtwork({ design }: { design: TemplateDesign }) {
  const Icon = icons[design.artwork];
  return <div aria-hidden="true" className="template-artwork" data-artwork={design.artwork} data-frame={design.frame}
    style={{ "--art-accent": design.accent } as CSSProperties}>
    <span className="template-artwork-block" /><span className="template-artwork-mark"><Icon strokeWidth={1.35} /></span>
    <span className="template-artwork-lines" />
  </div>;
}
