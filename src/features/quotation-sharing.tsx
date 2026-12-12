"use client";

import { useRef, useState, type FormEvent } from "react";
import { Copy, Link2 } from "lucide-react";
import { bookingDefaults, bookingKinds, type BookingKind, type BookingSettings } from "../domain/booking";
import type { FormalQuotation } from "../domain/formal-quotation";
import { FormalQuotationDelivery } from "./transactional-email";
import { QuotationEmailComposer } from "./quotation-email";
import type { QuotationCustomerOptions, QuotationShare } from "../domain/quotation-share";
import { formatWorkspaceTimestamp } from "../domain/workspace-timestamps";
import { useWorkspaceContext } from "./workspace";

const contactOptions = [
  { key: "whatsapp", label: "WhatsApp", type: "tel" },
  { key: "email", label: "Email", type: "email" },
  { key: "phone", label: "Telephone", type: "tel" },
] as const;

export function QuotationSharing({ url, quotation, workspaceId, historical = false, canSendEmail = false }: { url: string; quotation: FormalQuotation; workspaceId: string; historical?: boolean; canSendEmail?: boolean }) {
  const { profile } = useWorkspaceContext();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [share, setShare] = useState<QuotationShare>();
  const [booking, setBooking] = useState<BookingSettings>(() => bookingDefaults(quotation));
  const [options, setOptions] = useState<QuotationCustomerOptions>();
  const [generated, setGenerated] = useState<{ generation: string; url: string }>();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const linkInput = useRef<HTMLInputElement>(null);

  async function load() {
    setOpen(true);
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error("Link status could not be loaded. Try again.");
      const state: QuotationShare = await response.json();
      setShare(state);
      setOptions(state.options);
      setBooking(state.booking ?? bookingDefaults(quotation));
    } catch (problem) {
      setShare(undefined);
      setError(problem instanceof Error ? problem.message : "Link status could not be loaded.");
    } finally {
      setBusy(false);
    }
  }

  async function change(action: "create" | "revoke") {
    if (!share || busy) return;
    if (share.expiresAt && !window.confirm(action === "revoke"
      ? "Revoke this customer link? It will stop opening the quotation."
      : "Replace this customer link? The previous link will stop working.")) return;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const response = await fetch(url, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, generation: share.generation }),
      });
      const result: Pick<QuotationShare, "generation" | "expiresAt"> & { token?: string; error?: string } = await response.json();
      if (!response.ok) throw new Error(result.error ?? "The customer link could not be updated.");
      setShare({ ...share, generation: result.generation, expiresAt: result.expiresAt });
      setGenerated(result.token && result.generation
        ? { generation: result.generation, url: window.location.origin + "/quotation#" + result.token }
        : undefined);
      setNotice(action === "revoke" ? "Customer link revoked." : "Customer link ready to copy.");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The customer link could not be updated.");
    } finally {
      setBusy(false);
    }
  }

  async function saveOptions(event: FormEvent, changes: { booking: BookingSettings } | QuotationCustomerOptions) {
    event.preventDefault();
    if (!share?.generation || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(url, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ generation: share.generation, ...changes }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "The customer options could not be saved.");
      if (generated?.generation === share.generation) setGenerated({ ...generated, generation: result.generation });
      if (result.booking) {
        setShare({ ...share, generation: result.generation, booking: result.booking });
        setBooking(result.booking);
        setNotice("Booking options saved.");
      } else {
        setShare({ ...share, generation: result.generation, options: result.options });
        setOptions(result.options);
        setNotice("Customer options saved.");
      }
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The customer options could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function copy(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      setNotice("Customer link copied.");
    } catch {
      linkInput.current?.select();
      setNotice("Customer link selected. Copy it using your device.");
    }
  }

  const link = share?.expiresAt && share.generation === generated?.generation ? generated?.url : undefined;
  return <div className="space-y-3">
    <button type="button" className="button button-outline" aria-expanded={open} disabled={busy}
      onClick={() => open ? setOpen(false) : void load()}><Link2 size={15} /> Customer link</button>
    {open && <>
      {busy && !share && <p role="status">Loading link status…</p>}
      {error && <p role="alert" className="notice error-notice">{error}</p>}
      {error && <button type="button" className="button button-quiet" disabled={busy} onClick={() => void load()}>Reload link status</button>}
      {share && <>
        {share.expiresAt ? <p>Link expires <time dateTime={share.expiresAt}>{formatWorkspaceTimestamp(share.expiresAt, quotation)}</time>.</p>
          : <p>{historical ? "There is no active customer link for this version." : "Anyone with the link can view and download this quotation until the link expires or you revoke it."}</p>}
        {link && <label className="input-field">
          <span>Shareable quotation link</span>
          <input ref={linkInput} value={link} readOnly onFocus={(event) => event.target.select()} />
        </label>}
        <div className="inline-actions flex-wrap">
          {link && <button type="button" className="button button-primary" disabled={busy}
            onClick={() => void copy(link)}><Copy size={15} /> Copy link</button>}
          {!historical && <button type="button" className={link ? "button button-outline" : "button button-primary"} disabled={busy}
            onClick={() => void change("create")}>{share.expiresAt ? "Replace link" : "Create link"}</button>}
          {share.expiresAt && <button type="button" className="button button-outline" disabled={busy}
            onClick={() => void change("revoke")}>Revoke link</button>}
        </div>
        {!historical && canSendEmail && <FormalQuotationDelivery quotation={quotation} workspaceId={workspaceId} hasLink={Boolean(share.expiresAt)} />}
        {link && <QuotationEmailComposer key={link} workspaceId={workspaceId} quotation={quotation} link={link} />}
        {share.acceptedAt && <p role="status"><strong>Customer accepted</strong> · <time dateTime={share.acceptedAt}>
          {formatWorkspaceTimestamp(share.acceptedAt, quotation)}</time></p>}
        {!historical && share.generation && options && <form className="space-y-3" onSubmit={(event) => void saveOptions(event, options)}>
          <fieldset disabled={busy} className="space-y-3">
            <legend className="font-semibold">Customer options</legend>
            <label className="check-field">
              <input type="checkbox" checked={options.acceptanceEnabled}
                onChange={(event) => setOptions({ ...options, acceptanceEnabled: event.target.checked })} />
              Allow online acceptance
            </label>
            {contactOptions.map(({ key, label, type }) => <div className="space-y-2" key={key}>
              <label className="check-field">
                <input type="checkbox" checked={options[key] !== null} onChange={(event) =>
                  setOptions({ ...options, [key]: event.target.checked
                    ? (key === "email" ? quotation.businessEmail : key === "phone" ? profile?.info.phone.slice(0, 24) ?? "" : "") : null })} />
                Enable {label}
              </label>
              {options[key] !== null && <label className="input-field"><span>{label} {type === "tel" ? "number" : "address"}</span>
                <input required type={type} maxLength={type === "tel" ? 24 : 160} value={options[key]}
                  placeholder={type === "tel" ? "+ country code and number" : undefined}
                  onChange={(event) => setOptions({ ...options, [key]: event.target.value })} />
              </label>}
            </div>)}
            <button type="submit" className="button button-outline">Save customer options</button>
          </fieldset>
        </form>}
        {!historical && share.expiresAt && <details className="booking-share-settings rounded-lg border p-3">
          <summary>Booking requests{share.booking?.enabled ? " · Enabled" : ""}</summary>
          <form className="space-y-3 pt-3" onSubmit={(event) => void saveOptions(event, { booking })}>
            <fieldset disabled={busy} className="space-y-3">
              <label className="check-field"><input type="checkbox" checked={booking.enabled}
                onChange={(event) => setBooking({ ...booking, enabled: event.target.checked })} /> Offer booking requests after acceptance</label>
              {booking.enabled && <>
                {!share.options.acceptanceEnabled && !share.acceptedAt && <p>Enable online acceptance in Customer options so customers can request a booking.</p>}
                <label className="input-field"><span>Booking type</span>
                  <select value={booking.kind} onChange={(event) => setBooking({ ...booking, kind: event.target.value as BookingKind })}>
                    {Object.entries(bookingKinds).map(([kind, labels]) => <option key={kind} value={kind}>{labels.label}</option>)}
                  </select>
                </label>
                {([["time", "Time preference"], ["location", bookingKinds[booking.kind].location], ["notes", "Additional information"]] as const)
                  .map(([key, label]) => <label key={key} className="check-field"><input type="checkbox" checked={booking[key]}
                    onChange={(event) => setBooking({ ...booking, [key]: event.target.checked })} /> Show {label.toLowerCase()}</label>)}
              </>}
              <button type="submit" className="button button-outline">Save booking options</button>
            </fieldset>
          </form>
        </details>}
        {notice && <p role="status">{notice}</p>}
      </>}
    </>}
  </div>;
}
