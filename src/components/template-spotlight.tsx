import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { officialTemplates } from "../domain/templates";
import { TemplateArtwork } from "./template-artwork";
import { IndustryMark } from "./industry-mark";

export function TemplateSpotlight({ template, preview, selected = false }: {
  template: typeof officialTemplates[number]; preview: string; selected?: boolean;
}) {
  return <article className="template-spotlight" data-frame={template.design.frame}>
    <TemplateArtwork design={template.design} />
    <div className="template-spotlight-content">
      <div className="template-spotlight-industry">
        <IndustryMark industryId={template.industryId} />
        <span>{template.name}</span><span className="template-tier">{template.plannedTier}</span>
      </div>
      <div><h2>{template.title}</h2><p>{template.description}</p></div>
      <div className="template-spotlight-actions">
        <Link className="button" href={preview} prefetch={false} aria-label={`Preview ${template.title}`}>
          Preview live quote <ArrowUpRight size={17} aria-hidden="true" />
        </Link>
        {selected && <span>Selected</span>}
      </div>
    </div>
  </article>;
}
