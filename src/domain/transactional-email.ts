import { brandPresentation, type BrandTheme } from "./branding.ts";

export const emailKinds = {
  "enquiry-customer": "Enquiry acknowledgement", "enquiry-business": "New enquiry",
  "quotation-issued": "Formal quotation", "acceptance-customer": "Acceptance acknowledgement",
  "acceptance-business": "Quotation accepted", "booking-customer": "Booking request acknowledgement",
  "booking-business": "New booking request", "booking-confirmed": "Booking confirmed",
  "booking-unavailable": "Booking date unavailable", "booking-cancelled": "Booking cancelled",
} as const;
export type EmailKind = keyof typeof emailKinds;
export const emailStates = {
  queued: "Queued", retrying: "Retry scheduled", dispatching: "Sending", captured: "Captured in local Mailpit",
  sent: "Accepted by Amazon SES", delivered: "Delivered to recipient mail server", bounced: "Bounced",
  complained: "Complaint received", failed: "Sending failed", skipped: "Skipped", unconfirmed: "Sending unconfirmed",
} as const;
export type EmailState = keyof typeof emailStates;
export type EmailStatusSummary = { kind: EmailKind; state: EmailState; updated_at: string };
export type EmailPreferences = {
  email: string; verifiedAccountEmail: string; verified: boolean; enquiries: boolean; acceptances: boolean; bookings: boolean;
  version: number; bookingRelevant: boolean;
};
export type EmailContent = { subject: string; text: string; html: string };
export type EmailPresentation = {
  kind: EmailKind; business: string; customer: string; reference: string; service: string; theme: BrandTheme;
  industry?: string; total?: string; date?: string; validUntil?: string; terms?: string; version?: number;
  url?: string; replyTo?: string; custom?: { subject: string; body: string }; wedding?: boolean;
};

export function deliveryAddress(value: unknown): string | undefined {
  if (typeof value !== "string") return;
  const email = value.trim().toLowerCase();
  if (email.length > 160 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(email)
    || email.split("@")[0].length > 64 || /(?:^\.|\.\.|\.@)/.test(email)) return;
  return email;
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/gu, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]!);

export function emailHeader(value: string) {
  return value.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/gu, " ").trim();
}

function safeEmailUrl(value?: string) {
  if (!value) return;
  const url = URL.parse(value);
  if (url && !url.username && !url.password &&
    (url.protocol === "https:" || (url.protocol === "http:" && url.hostname === "127.0.0.1"))) return url.href;
}

function copyFor(input: EmailPresentation) {
  const { kind, customer, wedding } = input;
  const name = emailHeader(customer).split(/\s+/u)[0] || "there";
  switch (kind) {
    case "enquiry-customer": return [`Thank you for your enquiry, ${name}!`, "Thank you for considering us", "We received your enquiry and will be in touch. The amount shown is your original estimate.", "View your enquiry"];
    case "enquiry-business": return [`New enquiry from ${customer}`, "You have a new enquiry", "Review the customer’s original enquiry and estimate in your workspace.", "View enquiry"];
    case "quotation-issued": return [wedding ? "Your personalized photography quotation" : "Your quotation is ready",
      wedding ? "Your special day, beautifully captured." : "Your quotation is ready", "Your issued quotation includes the services, price and terms for your review.", "View quotation"];
    case "acceptance-customer": return ["Thank you for accepting your quotation", "We’re excited to work with you!", "Your acceptance has been recorded. We’ll be in touch about the next steps.", "View accepted quotation"];
    case "acceptance-business": return [`${customer} accepted your quotation`, "Great news! Your quotation was accepted.", "The customer accepted the issued quotation. Open it to review the details and follow up.", "View accepted quotation"];
    case "booking-customer": return ["We received your booking request", wedding ? "Let’s plan your special day" : "We received your booking request", "We’ll check availability and confirm separately. Your request is awaiting confirmation.", "View booking"];
    case "booking-business": return [`New booking request from ${customer}`, "Review booking request", "Check your availability before making a decision in your workspace.", "Review booking request"];
    case "booking-confirmed": return ["Your booking is confirmed!", "Save the date!", "The business confirmed your booking for the date shown below.", "View booking"];
    case "booking-unavailable": return ["Your preferred booking date is unavailable", "Let’s find another date", "The business couldn’t accommodate your preferred date. Get in touch to discuss an alternative.", "View booking"];
    case "booking-cancelled": return ["Your booking was cancelled", "Booking cancelled", "The business cancelled this booking. Get in touch if you have any questions.", "View booking"];
  }
}

export function renderTransactionalEmail(input: EmailPresentation): EmailContent {
  const [subject, heading, fixedMessage, action] = copyFor(input);
  const url = safeEmailUrl(input.url);
  const replyTo = deliveryAddress(input.replyTo);
  const cta = url ?? (replyTo && `mailto:${replyTo}`);
  const ctaText = url ? action : "Contact the business";
  const message = input.custom?.body ?? fixedMessage;
  const rows: [string, string][] = [["Customer", input.customer], ["Service", input.service], ["Reference", input.reference]];
  if (input.version !== undefined) rows.push(["Quotation version", String(input.version)]);
  if (input.total) rows.push([input.kind.startsWith("enquiry") ? "Estimated amount" : "Quotation amount", input.total]);
  if (input.validUntil) rows.push(["Valid through", input.validUntil]);
  if (input.date) rows.push([input.kind === "booking-confirmed" ? "Confirmed date" : "Preferred date", input.date]);
  const signoff = `Thank you,\n${input.business}`;
  const text = [heading, message, rows.map(([label, value]) => `${label}: ${value}`).join("\n"),
    input.terms && "Quotation terms\n" + input.terms, cta && `${ctaText}: ${cta}`,
    signoff, replyTo && "Questions? Reply to this email.", "Powered by InstantQuote"].filter(Boolean).join("\n\n");

  const theme = brandPresentation(input.theme);
  const accent = theme["--brand-color"];
  const font = escapeHtml(theme["--brand-font"]);
  const ink = theme["--brand-text"];
  const secondary = input.wedding ? "#927450" : accent;
  const initials = input.wedding && input.business === "Eleanor & Lucas" ? "E&L"
    : input.business.trim().split(/\s+/u).slice(0, 2).map((word) => Array.from(word)[0]).join("");
  const table = rows.map(([label, value]) => `<tr><th scope="row" align="left" style="padding:5px 10px 5px 0;vertical-align:top;font-weight:normal;width:38%">${escapeHtml(label)}</th><td style="padding:5px 0;font-weight:600;overflow-wrap:anywhere;word-break:break-word">${escapeHtml(value)}</td></tr>`).join("");
  const paragraph = (value: string) => escapeHtml(value).replaceAll("\n", "<br>");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(input.custom?.subject ?? subject)}</title></head>
<body style="margin:0;padding:0;background:${theme["--brand-background"]};color:${ink};font-family:Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${theme["--brand-background"]}"><tr><td align="center" style="padding:18px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px"><tr><td style="padding:18px 12px 22px;text-align:center;border-bottom:1px solid ${secondary}">
<span aria-hidden="true" style="display:inline-block;border:3px double ${secondary};border-radius:50%;width:52px;line-height:52px;font-size:17px;font-family:${font}">${escapeHtml(initials)}</span>
<p style="margin:9px 0 5px;font:normal 27px ${font}">${escapeHtml(input.business)}</p>
${input.industry ? `<p style="margin:0;font-size:13px">${escapeHtml(input.industry)}</p>` : ""}</td></tr>
<tr><td style="padding:22px 13px 10px"><h1 style="margin:0 0 13px;font:normal 30px/1.12 ${font}">${escapeHtml(heading)}</h1>
<p style="font-size:16px;line-height:1.55;margin:0 0 18px">${paragraph(message)}</p>
<table width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;color:#40352c;border:1px solid #dedad2;border-radius:9px;table-layout:fixed;font-size:14px"><tr><td style="padding:12px 14px"><table width="100%" cellpadding="0" cellspacing="0">${table}</table></td></tr></table>
${input.terms ? `<p style="line-height:1.5"><strong>Quotation terms</strong><br>${paragraph(input.terms)}</p>` : ""}
${cta ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:18px 0"><tr><td bgcolor="${accent}" style="border-radius:6px"><a href="${escapeHtml(cta)}" style="display:inline-block;padding:13px 20px;color:${theme["--brand-ink"]};font-size:15px;font-weight:bold;text-decoration:none">${escapeHtml(ctaText)}</a></td></tr></table>` : ""}
<p style="font-size:15px;line-height:1.5">${paragraph(signoff)}</p>
${replyTo ? '<p style="font-size:14px;line-height:1.5">Questions? Reply to this email.</p>' : ""}</td></tr>
<tr><td style="border-top:1px solid ${secondary};padding:13px;text-align:center;font-size:12px">Powered by InstantQuote</td></tr></table>
</td></tr></table></body></html>`;
  return { subject: emailHeader(input.custom?.subject ?? subject).slice(0, 200), text, html };
}
