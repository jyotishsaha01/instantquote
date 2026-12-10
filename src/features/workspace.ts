"use client";

import { createContext, createElement, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { applyBusiness, type BusinessProfile } from "../domain/business-profile";
import { pricedDraft, quoteDraft, type SavedDraft } from "../domain/quote-draft";
import { currencyDigits } from "../domain/currency";
import { existingPricingAccess, type PricingAccess } from "../domain/pricing-entitlements";
import { standardPricing } from "../domain/pricing-model";
import type { Currency, Quote } from "../domain/quote";
import { fromTemplate } from "../domain/templates";
import type { DraftRecoverySeal } from "../domain/draft-recovery";
import { createDraftRecovery } from "./draft-recovery";
import { createDraftEditor } from "./quote-draft-editor";

export const statuses = ["New", "Contacted", "Won", "Lost"] as const;
export type Status = typeof statuses[number];
export type Lead = {
  id: string; name: string; email: string; service: string; total: number; currency: Currency;
  date: string; status: Status; notes: string; sample: boolean;
  answers?: { label: string; value: string }[];
};
export type Publication = { quote: Quote; slug: string; date: string };
type Workspace = { draft: Quote; quoteCurrencyOverride?: Currency; activeSlug: string; publications: Record<string, Publication>; leads: Lead[] };

const initial: Workspace = {
  draft: fromTemplate("cleaning"), activeSlug: "", publications: {},
  leads: [
    { id: "example-1", name: "Olivia Martin", email: "olivia@example.com", service: "Home cleaning estimate", total: 18500, currency: "USD", date: "2026-11-28T08:00:00Z", status: "New", notes: "", sample: true },
    { id: "example-2", name: "James Patel", email: "james@example.com", service: "Car detailing estimate", total: 14900, currency: "USD", date: "2026-11-27T08:00:00Z", status: "Contacted", notes: "", sample: true },
    { id: "example-3", name: "Emma Wilson", email: "emma@example.com", service: "Exterior cleaning estimate", total: 24000, currency: "USD", date: "2026-11-26T08:00:00Z", status: "Won", notes: "", sample: true },
  ],
};

export function createDemoStore(scope?: string) {
  const key = scope ? `instantquote.prototype.v1.${scope}` : "instantquote.prototype.v1";
  const eventName = `instantquote:workspace:${key}`;
  let cachedRaw: string | null | undefined;
  let cached = initial;

  function snapshot() {
    try {
      const raw = localStorage.getItem(key);
      if (raw !== cachedRaw) {
        cached = raw ? JSON.parse(raw) as Workspace : initial;
        cachedRaw = raw;
      }
    } catch {
      // An unavailable browser store keeps fictional data in memory.
    }
    return cached;
  }

  function subscribe(callback: () => void) {
    function onStorage(event: StorageEvent) {
      if (event.key === key || event.key === null) callback();
    }
    window.addEventListener("storage", onStorage);
    window.addEventListener(eventName, callback);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(eventName, callback);
    };
  }

  function update(change: (state: Workspace) => Workspace) {
    cached = change(snapshot());
    const serialized = JSON.stringify(cached);
    try {
      localStorage.setItem(key, serialized);
      cachedRaw = serialized;
    } catch {
      // Preserve the in-memory demo when the browser cannot persist it.
    }
    window.dispatchEvent(new Event(eventName));
  }

  function sampleOnly(draft: Quote): Quote {
    if (!scope) return draft;
    const { business, logo, color, currency } = fromTemplate(draft.industry);
    const { branding: _branding, cover: _cover, description: _description, ...sample } = draft;
    return { ...sample, business, logo, color, currency };
  }

  return {
    snapshot,
    subscribe,
    saveDraft(draft: Quote) {
      update((state) => ({ ...state, draft: sampleOnly(draft), quoteCurrencyOverride: undefined }));
    },
    editDraft(patch: Partial<Quote>) {
      update((state) => ({ ...state, draft: sampleOnly({ ...state.draft, ...patch }), quoteCurrencyOverride: patch.currency ?? state.quoteCurrencyOverride }));
    },
    publishDraft(draft: Quote) {
      const { activeSlug } = snapshot();
      const slug = activeSlug || (scope ? "sample-quote" : draft.business.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 55)) || "demo-quote";
      update((state) => ({
        ...state, activeSlug: slug,
        publications: { ...state.publications, [slug]: { slug, quote: structuredClone({ ...sampleOnly(draft), currency: draft.currency }), date: new Date().toISOString() } },
      }));
      return slug;
    },
    addLead(lead: Omit<Lead, "id" | "date" | "status" | "notes" | "sample">) {
      update((state) => ({
        ...state,
        leads: [{ ...lead, id: crypto.randomUUID(), date: new Date().toISOString(), status: "New", notes: "", sample: false }, ...state.leads],
      }));
    },
    updateLead(id: string, patch: Pick<Lead, "status" | "notes">) {
      update((state) => ({ ...state, leads: state.leads.map((lead) => lead.id === id ? { ...lead, ...patch } : lead) }));
    },
  };
}

type WorkspaceContext = {
  root: "/app" | "/demo"; profile: BusinessProfile | null; canEditProfile: boolean; store: ReturnType<typeof createDemoStore>;
  draftEditor?: ReturnType<typeof createDraftEditor>; recovery?: ReturnType<typeof createDraftRecovery>; pricingAccess: PricingAccess; prepareDraftExit?: () => Promise<boolean>;
};
const Context = createContext<WorkspaceContext>({ root: "/demo", profile: null, canEditProfile: false, store: createDemoStore(), pricingAccess: existingPricingAccess });

type WorkspaceProviderProps = Omit<WorkspaceContext, "store" | "canEditProfile" | "draftEditor" | "pricingAccess" | "recovery" | "prepareDraftExit"> & {
  scope?: string; canEditProfile?: boolean; children: ReactNode; pricingAccess?: PricingAccess; initialDraft?: SavedDraft | null; draftLoadFailed?: boolean; formId?: string; templateId?: string; recoverySeal?: DraftRecoverySeal; editorAccount?: string;
};

export function WorkspaceProvider({ root, profile, canEditProfile = false, scope, children, initialDraft, draftLoadFailed = false, formId, templateId, recoverySeal, editorAccount, pricingAccess = existingPricingAccess }: WorkspaceProviderProps) {
  const store = useMemo(() => createDemoStore(scope), [scope]);
  const [draftEditor] = useState(() => profile && initialDraft !== undefined
    ? createDraftEditor(profile.id, initialDraft, draftLoadFailed, formId, templateId, editorAccount) : undefined);
  const [recovery] = useState(() => draftEditor && recoverySeal ? createDraftRecovery(draftEditor, recoverySeal) : undefined);
  useEffect(() => {
    if (!draftEditor || !recovery) return;
    const network = () => draftEditor.setOnline(navigator.onLine);
    draftEditor.resume();
    network();
    window.addEventListener("online", network);
    window.addEventListener("offline", network);
    let disconnect: (() => void) | undefined;
    try {
      if (crypto.subtle) disconnect = recovery.connect(window.localStorage);
    } catch { /* Storage can be disabled by the browser. */ }
    window.addEventListener("focus", recovery.refresh);
    return () => {
      draftEditor.pause();
      disconnect?.();
      window.removeEventListener("online", network);
      window.removeEventListener("offline", network);
      window.removeEventListener("focus", recovery.refresh);
    };
  }, [draftEditor, recovery]);
  const prepareDraftExit = draftEditor && (async () => Boolean(await recovery?.checkpoint()) || await draftEditor.flush());
  return createElement(Context.Provider, { value: { root, profile, canEditProfile, store, draftEditor, recovery, pricingAccess, prepareDraftExit } }, children);
}

export function useWorkspaceContext() {
  return useContext(Context);
}

const noDraft = () => undefined;
const noSubscription = () => () => undefined;

export function useWorkspace() {
  const { store, profile, canEditProfile, draftEditor } = useWorkspaceContext();
  const state = useSyncExternalStore(store.subscribe, store.snapshot, () => initial);
  const saved = useSyncExternalStore(draftEditor?.subscribe ?? noSubscription,
    draftEditor?.snapshot ?? noDraft, draftEditor?.serverSnapshot ?? noDraft);
  const starter = profile ? initial : state;
  const configuration = saved?.configuration ?? quoteDraft(starter.draft, starter.quoteCurrencyOverride);
  const currency = configuration.currencyOverride ?? profile?.currency ?? state.draft.currency;
  const priced = pricedDraft(configuration, currency);
  const { industry, title, fields, pricing, pricingModel, fieldRegion, experience, conditions, design } = priced;
  const draft = profile ? applyBusiness({ ...starter.draft, industry, title, fields, pricing, pricingModel, fieldRegion, experience, conditions, design, currency,
    locale: profile.locale, timeZone: profile.timeZone, countryCode: profile.countryCode }, profile, configuration.appearance) : state.draft;

  function editDraft(patch: Partial<Quote>) {
    if (!profile) {
      store.editDraft(patch);
    } else if (canEditProfile && draftEditor) {
      const current = draftEditor.snapshot().configuration ?? quoteDraft(initial.draft);
      const activeCurrency = current.currencyOverride ?? profile.currency;
      const next = { ...pricedDraft(current, activeCurrency), ...patch };
      const nextCurrency = patch.currency ?? activeCurrency;
      if (patch.fields) next.fieldRegion ??= { countryCode: profile.countryCode, timeZone: profile.timeZone };
      if (!next.pricingModel && (currencyDigits[activeCurrency] !== 2 || currencyDigits[nextCurrency] !== 2
        || next.fields.some((field) => field.kind === "date" || field.measure || field.when || field.taxable !== undefined))) {
        next.pricingModel = standardPricing();
      }
      draftEditor.replace(quoteDraft(next, next.pricingModel ? nextCurrency : patch.currency ?? current.currencyOverride ?? (patch.fields ? nextCurrency : null)));
    }
  }

  return { ...state, draft, saved, editDraft, configuration, priced };
}

export function quotePath(root: WorkspaceContext["root"], slug: string, embed = false) {
  if (root === "/app") return `/app/${embed ? "embed" : "quote"}/${slug}`;
  return `/${embed ? "embed" : "quote"}/${slug}`;
}
