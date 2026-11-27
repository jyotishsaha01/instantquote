"use client";

import { useState } from "react";
import { Minus, Plus, Sparkles } from "lucide-react";
import { calculate, money } from "../domain/quote";
import { fromTemplate } from "../domain/templates";

const sample = fromTemplate("cleaning");

export default function LandingExample() {
  const [rooms, setRooms] = useState(3);
  const total = calculate(sample, { rooms: String(rooms), service: "regular", oven: false }).total;

  return <div className="hero-quote">
    <div className="hero-quote-name"><span><Sparkles size={17} /></span><div><strong>Home cleaning</strong><small>Example quote</small></div></div>
    <div className="hero-quote-rooms">
      <span>Bedrooms</span>
      <div className="stepper">
        <button type="button" aria-label="Remove a bedroom" disabled={rooms <= 1} onClick={() => setRooms(rooms - 1)}><Minus size={13} /></button>
        <output aria-label="Bedroom count">{rooms}</output>
        <button type="button" aria-label="Add a bedroom" disabled={rooms >= 8} onClick={() => setRooms(rooms + 1)}><Plus size={13} /></button>
      </div>
    </div>
    <div className="hero-quote-total"><span>Estimated total</span><strong aria-live="polite">{money(total, "USD")}</strong></div>
  </div>;
}
