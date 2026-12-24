"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

export const previewViewports = {
  desktop: { label: "Desktop", width: 1120, height: 780 },
  tablet: { label: "Tablet", width: 768, height: 850 },
  mobile: { label: "Mobile", width: 390, height: 700 },
  embed: { label: "Embedded", width: 460, height: 650 },
} as const;
export type PreviewDevice = keyof typeof previewViewports;

// WebKit suppresses native control events in a script-sandboxed document, including
// listeners installed by the parent React portal. Keep scripts disallowed by the
// frame's own CSP while permitting those trusted parent-side listeners to run.
const frameDocument = `<!doctype html><html lang="en">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none'; base-uri 'none'">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Customer quotation preview</title>
</head>
<body><div id="quote-preview"></div></body>
</html>`;

export function QuotePreviewFrame({ device, children, unavailable }: { device: PreviewDevice; children: ReactNode; unavailable?: boolean }) {
  const viewport = previewViewports[device];
  const frame = useRef<HTMLIFrameElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(0);
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const actualWidth = device === "desktop" || device === "tablet" ? viewport.width
    : Math.min(viewport.width, available || viewport.width);
  const scale = Math.min(1, (available || actualWidth) / actualWidth);

  useEffect(() => {
    if (!slot.current) return;
    const observer = new ResizeObserver(([entry]) => setAvailable(Math.floor(entry.contentRect.width)));
    observer.observe(slot.current);
    return () => observer.disconnect();
  }, []);

  const connect = useCallback(() => {
    frame.current?.setAttribute("csp", "script-src 'none'; object-src 'none'; base-uri 'none'");
    const preview = frame.current?.contentDocument;
    const mount = preview?.getElementById("quote-preview");
    if (!preview || !mount) return;
    if (!preview.querySelector('meta[http-equiv="Content-Security-Policy"]')) {
      const csp = preview.createElement("meta");
      csp.httpEquiv = "Content-Security-Policy";
      csp.content = "script-src 'none'; object-src 'none'; base-uri 'none'";
      preview.head.prepend(csp);
    }
    // Copy only stylesheets. The frame runs the parent React tree and its own CSS viewport.
    if (!preview.head.hasAttribute("data-preview-styles")) {
      for (const style of document.head.querySelectorAll('link[rel="stylesheet"], style')) {
        const copy = preview.importNode(style, true);
        if (copy instanceof HTMLLinkElement && style instanceof HTMLLinkElement) copy.href = style.href;
        preview.head.append(copy);
      }
      preview.head.setAttribute("data-preview-styles", "");
    }
    setTarget(mount);
  }, []);
  // The static frame can finish loading before hydration attaches its load handler.
  useEffect(connect, [connect]);

  return <div className="quote-preview-device" ref={slot}>
    {available > 0 && scale < .95 && <p className="muted quote-preview-size">{viewport.width} px viewport fitted to this panel</p>}
    <div className="quote-preview-window" style={{ width: available ? actualWidth * scale : "100%", height: available ? viewport.height * scale : 180 }}
      aria-busy={!target || unavailable} inert={unavailable}>
      <iframe title={`${viewport.label} customer preview`} ref={frame} srcDoc={frameDocument} onLoad={connect}
        sandbox="allow-same-origin allow-forms allow-scripts" className="quote-preview-iframe"
        {...({ csp: "script-src 'none'; object-src 'none'; base-uri 'none'" } as Record<string, string>)}
        style={{ width: actualWidth, height: viewport.height, transform: `scale(${scale})`, visibility: available && !unavailable ? undefined : "hidden" }} />
    </div>
    {target && createPortal(<main className={device === "embed" ? "public-embed quote-preview-canvas" : "public-page quote-preview-canvas"}>
      {children}
    </main>, target)}
  </div>;
}
