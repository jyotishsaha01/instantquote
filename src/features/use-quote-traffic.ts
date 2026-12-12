"use client";

import { useEffect, useRef } from "react";

export function useQuoteTraffic(slug: string | undefined, version: number | undefined, estimated: boolean, embedded = false, attribution?: string) {
  const visit = useRef<{ slug: string; id: string }>(null);
  const sent = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!slug || !version) return;
    if (visit.current?.slug !== slug) {
      const key = `instantquote-visit:${slug}`;
      let id = crypto.randomUUID();
      try {
        const existing = sessionStorage.getItem(key);
        if (existing && /^[0-9a-f-]{36}$/.test(existing)) id = existing;
        else sessionStorage.setItem(key, id);
      } catch {
        // An embedded page may have browser storage disabled.
      }
      visit.current = { slug, id };
      sent.current.clear();
    }
    const event = `${version}:${estimated}`;
    if (sent.current.has(event)) return;
    sent.current.add(event);
    void fetch(`/api/public-quotes/${slug}/traffic`, {
      method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true,
      body: JSON.stringify({ version, visitId: visit.current.id, estimated, attribution, ...(embedded && { embedded: true }) }),
    }).catch(() => {});
  }, [slug, version, estimated, embedded, attribution]);
}
