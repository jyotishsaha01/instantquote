import type { Answers } from "./quote.ts";

export const tradeFixtures: { id: string; answer: Answers; expected: number | null; standard: number | null; standardUpper?: number }[] = [
  { id: "TPL-JUNK-001", answer: { "additional-item": true }, expected: 19_500, standard: 16_000 }, // $160 + $35
  { id: "TPL-JUNK-002", answer: { handling: "charge" }, expected: 35_000, standard: 31_000 }, // 4 × $30 + 2 × $45 + 2 × $50 + $40
  { id: "TPL-HVAC-001", answer: { filter: true }, expected: 19_000, standard: 16_000 }, // 2 × ($80 + $15)
  { id: "TPL-HVAC-002", answer: { scope: "validated", installation: "replacement", removal: true }, expected: 240_000, standard: 220_000, standardUpper: 280_000 }, // 2 × ($900 + $250) + $100
  { id: "TPL-PLUMB-001", answer: { visit: "separate" }, expected: 17_500, standard: 14_000 }, // 2 × $70 + $35
  { id: "TPL-PLUMB-002", answer: { removal: true }, expected: 45_000, standard: 42_000 }, // 2 × $120 + 3 × $60 + $30
  { id: "TPL-ELEC-001", answer: { visit: "separate" }, expected: 16_000, standard: 13_500 }, // 3 × $45 + $25
  { id: "TPL-ELEC-002", answer: { scope: "validated", materials: "separate" }, expected: 60_000, standard: 54_000, standardUpper: 66_000 }, // 6 × $40 + 4 × $75 + $60
  { id: "TPL-ROOF-001", answer: { problem: "leak", inspection: true }, expected: null, standard: null },
  { id: "TPL-ROOF-002", answer: { scope: "validated", removal: true, disposal: true }, expected: 520_000, standard: 480_000, standardUpper: 580_000 }, // 10 × ($400 + $100) + $200
];

type Expected = [total: number | null, upper?: number];
export const officialPricingFixtures: Record<string, [first: Expected, second: Expected, upgrade: number]> = {
  CLN: [[12000], [16150], 3400],           // ($75 + 2 × $25 + $20 + $45) × 85%; scope adds $40 × 85%
  AUT: [[8900], [13900], 8800],            // $109 + $30
  PW: [[18750], [21750], 8500],            // $95 + 350 × $.35
  COM: [[18300,23300], [22300,29800],6500],// $115 + 900 × $.12
  CRP: [[10500], [12500], 6800],           // $65 + 2 × $30
  WIN: [[11000], [14000], 5200],           // $70 + 10 × $7
  MOVC: [[23000,31000], [26500,36500],6500], // $145 + 3 × $40
  WASH: [[5000], [7000], 5500],            // $45 + $25
  CER: [[16000,28000], [21000,36000],13500],
  LAND: [[26700,35700], [31700,45700],18000], // $145 + 900 × $.08 + 2 × $50
  LAWN: [[5200], [7500], 4200],            // $48 + 900 × $.03
  PEST: [[null], [12500,19000],4500],      // inspection request vs recurring estimate
  PAINT: [[29250,37750], [34750,47250],15500], // $135 + 250 × $.85
  FLOOR: [[122000,142000], [128500,153500],18500], // $185 + 200 × $5.50
  FENCE: [[87000,103000], [94000,116000],16000], // $220 + 30 × $24
  HAND: [[17000], [21500], 3800],          // $85 + 2 × $65
  EVT: [[149900], [149900], 0],             // $1,499 Signature package
  VID: [[52000,64000], [63000,81000],18000], // $330 + 3 × $100
  CAT: [[59000], [67000], 16000],          // $190 + 20 × $24
  EVENT: [[45000,65000], [60000,85000],18500], // $400 + 40 × $5
  WEB: [[60000,78000], [82000,107000],22000], // $420 + 4 × $100
  GRAPH: [[24000], [42000], 17000],
  MKT: [[44000,56000], [58000,76000],12000], // $420 + $160
  CONS: [[15500], [22500], 16000],         // $105 + $120
  EQ: [[15000], [18500], 11500],           // $65 + 2 × $60
  FURN: [[12500], [17000], 12500],         // $90 + 4 × $15 + $20
  MOVE: [[36500,46500], [44000,58000],22000], // $185 + 3 × $75 + 15 × $2
  DEL: [[4500], [6000], 2500],             // $37 + 10 × $1.70 + 5 × $1.20
  PRINT: [[6900], [9200], 3800],           // $47 + 100 × $.45
  PET: [[5800], [8400], 3200],             // $64 + $20
};
