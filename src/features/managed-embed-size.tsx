"use client";

import { useEffect } from "react";
import { embedChannel, maxEmbedHeight } from "../domain/website-integration";

export function ManagedEmbedSize({ parent, instance }: { parent: string; instance: string }) {
  useEffect(() => {
    if (window.parent === window) return;
    const container = document.querySelector("main.public-embed");
    if (!container) return;
    let observed: Element | null = null;
    let frame = 0;
    let last = 0;
    function report() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!observed) return;
        const height = Math.min(maxEmbedHeight, Math.max(240, Math.ceil(observed.getBoundingClientRect().height + 20)));
        if (height === last) return;
        last = height;
        window.parent.postMessage({ type: embedChannel, instance, height }, parent);
      });
    }
    const resize = new ResizeObserver(report);
    function observe() {
      resize.disconnect();
      observed = container?.firstElementChild ?? null;
      if (observed) resize.observe(observed);
      report();
    }
    const changes = new MutationObserver(observe);
    changes.observe(container, { childList: true });
    observe();
    return () => { resize.disconnect(); changes.disconnect(); cancelAnimationFrame(frame); };
  }, [parent, instance]);
  return null;
}
