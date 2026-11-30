import type { Answers } from "../src/domain/quote.ts";

export const tradeFixtures: { id: string; answer: Answers; expected: number | null; standard: number | null }[] = [
  { id: "TPL-JUNK-001", answer: { "additional-item": true }, expected: 19_500, standard: 16_000 }, // $160 + $35
  { id: "TPL-JUNK-002", answer: { handling: "charge" }, expected: 35_000, standard: 31_000 }, // 4 × $30 + 2 × $45 + 2 × $50 + $40
  { id: "TPL-HVAC-001", answer: { filter: true }, expected: 19_000, standard: 16_000 }, // 2 × ($80 + $15)
  { id: "TPL-HVAC-002", answer: { scope: "validated", installation: "replacement", removal: true }, expected: 240_000, standard: 220_000 }, // 2 × ($900 + $250) + $100
  { id: "TPL-PLUMB-001", answer: { visit: "separate" }, expected: 17_500, standard: 14_000 }, // 2 × $70 + $35
  { id: "TPL-PLUMB-002", answer: { removal: true }, expected: 45_000, standard: 42_000 }, // 2 × $120 + 3 × $60 + $30
  { id: "TPL-ELEC-001", answer: { visit: "separate" }, expected: 16_000, standard: 13_500 }, // 3 × $45 + $25
  { id: "TPL-ELEC-002", answer: { scope: "validated", materials: "separate" }, expected: 60_000, standard: 54_000 }, // 6 × $40 + 4 × $75 + $60
  { id: "TPL-ROOF-001", answer: { problem: "leak", inspection: true }, expected: null, standard: null },
  { id: "TPL-ROOF-002", answer: { scope: "validated", removal: true, disposal: true }, expected: 520_000, standard: 480_000 }, // 10 × ($400 + $100) + $200
];
