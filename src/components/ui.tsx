import Link from "next/link";
import { ArrowUpRight, CarFront, Droplets, Sparkles, Zap } from "lucide-react";
import type { CSSProperties } from "react";
import { homeCleaningTemplate } from "../domain/industry-configs/home-cleaning";
import { templateFor, templates } from "../domain/templates";

export function Wordmark({ dark = false }: { dark?: boolean }) {
  return <Link href="/" className={`wordmark ${dark ? "wordmark-light" : ""}`} aria-label="InstantQuote home">
    <span className="mark"><Zap size={17} strokeWidth={2.7} fill="currentColor" /></span><span>Instant<span className="wordmark-accent">Quote</span></span>
  </Link>;
}

export function TemplateIcon({ id, size = 22 }: { id: string; size?: number }) {
  const Icon = templateFor(id)?.id === homeCleaningTemplate.id ? Sparkles : id === "detailing" ? CarFront : Droplets;
  return <Icon size={size} strokeWidth={1.75} />;
}

export function TemplateCards({ selected, onSelect, root = "/app", readOnly = false, destination }: { selected?: string; onSelect?: (id: string) => void; root?: string; readOnly?: boolean; destination?: string }) {
  return <div className="template-grid">
    {templates.map((template) => {
      const active = templateFor(selected)?.id === template.id;
      const body = <>
        <span className={`template-icon ${template.id === homeCleaningTemplate.id ? "cleaning" : template.id}`}><TemplateIcon id={template.id} /></span>
        <span className="template-text"><strong>{template.name}</strong><span>{template.description}</span></span>
        {onSelect ? <span className="radio-mark" /> : !readOnly && <ArrowUpRight size={17} className="template-arrow" />}
      </>;
      if (readOnly) return <div className="template-card" key={template.id}>{body}</div>;
      return onSelect
        ? <button key={template.id} type="button" aria-pressed={active} className={`template-card ${active ? "selected" : ""}`} onClick={() => onSelect(template.id)}>{body}</button>
        : <Link className="template-card" key={template.id} href={`${destination ?? root + "/onboarding"}?industry=${template.id}`}>{body}</Link>;
    })}
  </div>;
}

export function BrandIcon({ logo, color, business }: { logo: string; color: string; business: string }) {
  return <span className="brand-icon" style={{ "--brand-color": color } as CSSProperties}>
    {logo ? <img src={logo} alt="" /> : business.trim().slice(0, 1).toUpperCase() || "Q"}
  </span>;
}
