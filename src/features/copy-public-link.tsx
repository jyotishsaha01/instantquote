"use client";

import { Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export function CopyPublicLink({ path, title, label = "Copy public link", onCopied, prominent = false }: { path: string; title?: string; label?: string; onCopied?: () => void; prominent?: boolean }) {
  return <CopyShareText value={() => new URL(path, location.origin).href} label={label} ariaLabel={title ? `${label} for ${title}` : undefined}
    copiedMessage="Public link copied." manualLabel="Copy this public link" onCopied={onCopied} prominent={prominent} />;
}

export function CopyShareText({ value, label, ariaLabel, copiedMessage, manualLabel, onCopied, prominent = false, multiline = false }: {
  value: () => string; label: string; ariaLabel?: string; copiedMessage: string; manualLabel: string;
  onCopied?: () => void; prominent?: boolean; multiline?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [manualText, setManualText] = useState("");
  const field = useRef<HTMLInputElement | HTMLTextAreaElement>(null);

  useEffect(() => {
    if (manualText) {
      field.current?.focus();
      field.current?.select();
    }
  }, [manualText]);

  async function copy() {
    const text = value();
    try {
      await navigator.clipboard.writeText(text);
      setManualText("");
      setCopied(true);
      onCopied?.();
    } catch {
      setCopied(false);
      if (manualText) {
        field.current?.focus();
        field.current?.select();
      } else {
        setManualText(text);
      }
    }
  }

  return <div className="copy-public-link">
    <button type="button" className={prominent ? "button button-primary" : "text-link"} aria-label={ariaLabel} onClick={copy}>
      <Copy size={14} aria-hidden="true" /> {label}
    </button>
    <span role="status" className="muted">{copied && copiedMessage}</span>
    {manualText && <label className="input-field">
      <span>{manualLabel}</span>
      {multiline ? <textarea ref={(node) => { field.current = node; }} value={manualText} readOnly rows={4} />
        : <input ref={(node) => { field.current = node; }} value={manualText} readOnly />}
    </label>}
  </div>;
}
