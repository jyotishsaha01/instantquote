"use client";

import { Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export function CopyPublicLink({ path, title }: { path: string; title?: string }) {
  const [copied, setCopied] = useState(false);
  const [manualUrl, setManualUrl] = useState("");
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (manualUrl) {
      field.current?.focus();
      field.current?.select();
    }
  }, [manualUrl]);

  async function copyLink() {
    const url = new URL(path, location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      setManualUrl("");
      setCopied(true);
    } catch {
      setCopied(false);
      if (manualUrl) {
        field.current?.focus();
        field.current?.select();
      } else {
        setManualUrl(url);
      }
    }
  }

  return <div className="copy-public-link">
    <button type="button" className="text-link" aria-label={title ? `Copy public link for ${title}` : undefined} onClick={copyLink}>
      <Copy size={14} aria-hidden="true" /> Copy public link
    </button>
    <span role="status" className="muted">{copied && "Public link copied."}</span>
    {manualUrl && <label className="input-field">
      <span>Copy this public link</span><input ref={field} value={manualUrl} readOnly />
    </label>}
  </div>;
}
