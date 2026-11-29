"use client";

import { useId, useState } from "react";
import { Eye, EyeOff } from "lucide-react";

export function PasswordField({ label, name, autoComplete, help }: {
  label: string; name: string; autoComplete: "current-password" | "new-password"; help?: string;
}) {
  const [visible, setVisible] = useState(false);
  const id = useId();
  const toggleLabel = (visible ? "Hide " : "Show ") + label.toLowerCase();
  return <div className="input-field">
    <label htmlFor={id}>{label}</label>
    <div className="relative">
      <input style={{ paddingInlineEnd: 44 }} id={id} name={name} type={visible ? "text" : "password"}
        autoComplete={autoComplete} minLength={autoComplete === "new-password" ? 12 : undefined} maxLength={72}
        aria-describedby={help ? id + "-help" : undefined} required />
      <button className="icon-button absolute right-1 top-1/2 -translate-y-1/2" type="button"
        aria-label={toggleLabel} aria-controls={id} onClick={() => setVisible(!visible)}>
        {visible ? <EyeOff size={17} /> : <Eye size={17} />}
      </button>
    </div>
    {help && <small id={id + "-help"}>{help}</small>}
  </div>;
}
