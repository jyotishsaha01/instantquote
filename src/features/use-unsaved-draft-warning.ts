"use client";

import { useEffect } from "react";

export function useUnsavedDraftWarning(shouldWarn: () => boolean) {
  useEffect(() => {
    function beforeUnload(event: BeforeUnloadEvent) {
      if (!shouldWarn()) return;
      event.preventDefault();
      event.returnValue = true;
    }
    function beforeLink(event: MouseEvent) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !shouldWarn()) return;
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
      if (link.pathname === location.pathname && link.search === location.search && link.hash) return;
      if (link.origin !== location.origin) return; // Browser navigation already uses beforeunload.
      if (window.confirm("Leave this draft without saving your latest changes?")) return;
      event.preventDefault();
      event.stopPropagation();
    }
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", beforeLink, true);
    return () => {
      document.removeEventListener("click", beforeLink, true);
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, [shouldWarn]);
}
