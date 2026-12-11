"use client";

import { useEffect } from "react";
import { popupChannel } from "../domain/quotation-popup";

export function ManagedPopupFrame({ parent, instance, available }: { parent: string; instance: string; available: boolean }) {
  useEffect(() => {
    if (window.parent === window) return;
    window.parent.postMessage({ type: available ? popupChannel.ready : popupChannel.unavailable, instance }, parent);
    function close(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      window.parent.postMessage({ type: popupChannel.close, instance }, parent);
    }
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [available, instance, parent]);
  return null;
}
