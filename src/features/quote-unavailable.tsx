import { FileQuestion } from "lucide-react";
import { defaultUnavailable, unavailableContactHref, type QuoteUnavailable } from "../domain/quote-publication";

export function QuoteUnavailableMessage({ settings = defaultUnavailable }: { settings?: QuoteUnavailable }) {
  return <div className="panel public-empty">
    <FileQuestion size={32} aria-hidden="true" />
    <h1>Quote unavailable</h1>
    <p>{settings.message || defaultUnavailable.message}</p>
    {settings.contact && <a className="button button-outline" href={unavailableContactHref(settings.contact)}>
      {settings.contact.kind === "email" ? "Email the business" : "Call the business"}
    </a>}
  </div>;
}
