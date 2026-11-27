"use client";

import { useSyncExternalStore } from "react";
import type { Currency, Quote } from "../domain/quote";
import { fromTemplate } from "../domain/templates";

export const statuses = ["New", "Contacted", "Won", "Lost"] as const;
export type Status = typeof statuses[number];
export type Lead = {
  id: string; name: string; email: string; service: string; total: number; currency: Currency;
  date: string; status: Status; notes: string; sample: boolean;
  answers?: { label: string; value: string }[];
};
export type Publication = { quote: Quote; slug: string; date: string };
type Workspace = { draft: Quote; activeSlug: string; publications: Record<string, Publication>; leads: Lead[] };

const key = "instantquote.prototype.v1";
const initial: Workspace = {
  draft: fromTemplate("cleaning"), activeSlug: "", publications: {},
  leads: [
    { id: "example-1", name: "Olivia Martin", email: "olivia@example.com", service: "Home cleaning estimate", total: 18500, currency: "USD", date: "2026-11-28T08:00:00Z", status: "New", notes: "", sample: true },
    { id: "example-2", name: "James Patel", email: "james@example.com", service: "Car detailing estimate", total: 14900, currency: "USD", date: "2026-11-27T08:00:00Z", status: "Contacted", notes: "", sample: true },
    { id: "example-3", name: "Emma Wilson", email: "emma@example.com", service: "Exterior cleaning estimate", total: 24000, currency: "USD", date: "2026-11-26T08:00:00Z", status: "Won", notes: "", sample: true },
  ],
};

let cachedRaw: string | null | undefined;
let cached = initial;
const eventName = "instantquote:workspace";

function snapshot() {
  try {
    const raw = localStorage.getItem(key);
    if (raw !== cachedRaw) {
      cached = raw ? JSON.parse(raw) as Workspace : initial;
      cachedRaw = raw;
    }
  } catch {
    // An unavailable browser store keeps the prototype in memory for this session.
  }
  return cached;
}

function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(eventName, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(eventName, callback);
  };
}

export function useWorkspace() {
  return useSyncExternalStore(subscribe, snapshot, () => initial);
}

function update(change: (state: Workspace) => Workspace) {
  cached = change(snapshot());
  const serialized = JSON.stringify(cached);
  try {
    localStorage.setItem(key, serialized);
    cachedRaw = serialized;
  } catch {
    cachedRaw = undefined;
    try { cachedRaw = localStorage.getItem(key); } catch { /* in-memory fallback */ }
  }
  window.dispatchEvent(new Event(eventName));
}

export function saveDraft(draft: Quote) {
  update((state) => ({ ...state, draft }));
}

export function editDraft(patch: Partial<Quote>) {
  update((state) => ({ ...state, draft: { ...state.draft, ...patch } }));
}

export function publishDraft() {
  const { draft, activeSlug } = snapshot();
  const slug = activeSlug || draft.business.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 55) || "demo-quote";
  update((state) => ({
    ...state, activeSlug: slug,
    publications: { ...state.publications, [slug]: { slug, quote: structuredClone(draft), date: new Date().toISOString() } },
  }));
  return slug;
}

export function addLead(lead: Omit<Lead, "id" | "date" | "status" | "notes" | "sample">) {
  update((state) => ({
    ...state,
    leads: [{ ...lead, id: crypto.randomUUID(), date: new Date().toISOString(), status: "New", notes: "", sample: false }, ...state.leads],
  }));
}

export function updateLead(id: string, patch: Pick<Lead, "status" | "notes">) {
  update((state) => ({ ...state, leads: state.leads.map((lead) => lead.id === id ? { ...lead, ...patch } : lead) }));
}
