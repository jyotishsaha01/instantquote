"use client";

import { useState } from "react";

export function Field({label,value,change,multiline = false}: {label:string;value:string;change:(value:string) => void;multiline?:boolean}) {
  return <label className="input-field"><span>{label}</span>
    {multiline ? <textarea rows={4} value={value} onChange={(event) => change(event.target.value)} />
      : <input value={value} onChange={(event) => change(event.target.value)} />}</label>;
}
export function NumberField({label,value,change}: {label:string;value:number;change:(value:number) => void}) {
  return <label className="input-field"><span>{label}</span><input type="number" min={0} value={value} onChange={(event) => change(Number(event.target.value))} /></label>;
}
export function Select({label,value,options,change}: {label:string;value:string;options:readonly (string | [string,string])[];change:(value:string) => void}) {
  return <label className="input-field"><span>{label}</span><select value={value} onChange={(event) => change(event.target.value)}>
    {options.map((item) => { const [key,name] = typeof item === "string" ? [item,item] : item; return <option value={key} key={key}>{name}</option>; })}
  </select></label>;
}
export function Tags({label,values,change}: {label:string;values:readonly string[];change:(value:string[]) => void}) {
  const [raw,setRaw] = useState(values.join(", "));
  return <Field label={label + " (comma separated)"} value={raw} change={(text) => {
    setRaw(text);
    const next = [...new Set(text.split(",").map((item) => item.trim()).filter(Boolean))];
    if (next.join(",") !== values.join(",")) change(next);
  }} />;
}
