// Unit tests of the DHL cost calculator (src/lib/dhl-calc.ts) against the 2026 rate cards.
// Run: npm run test:dhl
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { dhlCalc, dhlFreight, dhlOptions, dhlProduct, dhlZone, roundChargeable, type DhlInput, type DhlTariff } from "../src/lib/dhl-calc";

const t = JSON.parse(readFileSync(path.join(process.cwd(), "prisma", "data", "dhl-tarifas.json"), "utf8")) as DhlTariff;
let passed = 0;
const test = (name: string, f: () => void) => { try { f(); passed++; } catch (e) { console.error(`FAIL ${name}\n  ${(e as Error).message}`); process.exitCode = 1; } };

const base = (over: Partial<DhlInput>): DhlInput => ({
  date: "2026-06-15", origin: "US", dest: "CO", miami: false, account: "4738", shipType: "PARCEL", premium: "",
  pieces: [], autoOff: [], options: [], dutiesTaxesUsd: 0, declaredValueUsd: 0, fuelPct: null, demandUsdKg: 0, increasePct: 0, fuelApplies: {},
  customs: { on: false, tier: 0, dhl24: false, bodegajeWithDhl24: false, onlineProcess: false, lines: 0, dutiesTaxesCop: 0, days: 0, parciales: false, trm: null, ivaPct: 0, exportItems: [] },
  ...over,
});
const ok = (r: ReturnType<typeof dhlCalc>) => { if (!r.ok) throw new Error(`blocked: ${JSON.stringify(r.errors)}`); return r; };

// Freight only (no surcharges, no fuel): the owner's table, to the cent.
const FREIGHT: [string, "IMPORT" | "EXPORT" | "THIRD_COUNTRY", string, number, number, number][] = [
  ["4738", "IMPORT", "3", 12.3, 12.5, 143.5],
  ["102560094", "IMPORT", "3", 12.3, 12.5, 110.7],
  ["4738", "IMPORT", "2", 0.4, 0.5, 39.9],
  ["4738", "IMPORT", "5", 30.2, 31, 396.98],
  ["4738", "IMPORT", "5", 70, 70, 733.32],
  ["4738", "IMPORT", "5", 85.4, 86, 882.76],
  ["4738", "IMPORT", "6", 350, 350, 5461.93],
  ["102560094", "IMPORT", "2", 120, 120, 467.04],
  ["3236", "EXPORT", "2", 18.75, 19, 307.14],
  ["3236", "EXPORT", "4", 72.1, 73, 1265.66],
  ["4738", "THIRD_COUNTRY", "C", 24.6, 25, 274.85],
  ["4738", "THIRD_COUNTRY", "E", 95, 95, 1200.43],
  ["4738", "THIRD_COUNTRY", "D", 310, 310, 3221.59],
];
for (const [acct, product, zone, kgIn, kg, usd] of FREIGHT) {
  test(`freight ${acct} ${product} zone ${zone} ${kgIn} kg`, () => {
    assert.equal(roundChargeable(kgIn), kg);
    assert.equal(dhlFreight(t.accounts[acct].products[product], zone, kg), usd);
  });
}

test("third-country zones: US→MX = C, US→PE = E, DE→MX = D", () => {
  assert.equal(dhlZone(t, "THIRD_COUNTRY", "US", "MX", false), "C");
  assert.equal(dhlZone(t, "THIRD_COUNTRY", "US", "PE", false), "E");
  assert.equal(dhlZone(t, "THIRD_COUNTRY", "DE", "MX", false), "D");
});

test("product from origin and destination", () => {
  assert.equal(dhlProduct("US", "CO"), "IMPORT");
  assert.equal(dhlProduct("CO", "US"), "EXPORT");
  assert.equal(dhlProduct("US", "MX"), "THIRD_COUNTRY");
  assert.equal(dhlProduct("CO", "CO"), null);
});

test("USA: zone 3, zone 2 in the Miami area", () => {
  assert.equal(dhlZone(t, "IMPORT", "US", "CO", false), "3");
  assert.equal(dhlZone(t, "IMPORT", "US", "CO", true), "2");
  assert.equal(dhlZone(t, "EXPORT", "CO", "US", true), "2");
});

test("rounding of the chargeable weight", () => {
  assert.equal(roundChargeable(0.4), 0.5);
  assert.equal(roundChargeable(12.5), 12.5);
  assert.equal(roundChargeable(30), 30);
  assert.equal(roundChargeable(30.01), 31);
  assert.equal(roundChargeable(40.8), 41);
});

const PIECES = [{ qty: 1, kg: 18, l: 60, w: 40, h: 40 }, { qty: 1, kg: 12, l: 120, w: 30, h: 30 }];

test("full shipment: 4738 IMPORT from US (zone 3), two pieces, fuel 20 %", () => {
  const r = ok(dhlCalc(t, base({ pieces: PIECES, fuelPct: 20 })));
  assert.equal(r.product, "IMPORT"); assert.equal(r.zone, "3");
  assert.deepEqual(r.pieces.map((p) => p.chargeKg), [19.5, 22]); // each box rounded up: 19.2 → 19.5, 21.6 → 22 (owner, 2026-12-03)
  assert.equal(r.sumKg, 41.5); assert.equal(r.chargeableKg, 42);
  const line = (k: string) => r.lines.find((l) => l.key === k)?.amount;
  assert.equal(line("freight"), 327.82); // 42 kg (it was 321.97 at 41 kg, rounding the total once)
  assert.equal(line("oversize"), 33);
  assert.equal(line("fuel"), 72.16);
  assert.equal(r.lines.length, 3);
  assert.equal(r.transportUsd, 432.98);
  assert.deepEqual(r.notes, []);
});

test("customs: IMPORT, tier 0, 8 lines, D&T 1,500,000 COP, 6 days, 42 kg", () => {
  const r = ok(dhlCalc(t, base({ pieces: PIECES, fuelPct: 20, customs: { on: true, tier: 0, dhl24: false, bodegajeWithDhl24: false, onlineProcess: false, lines: 8, dutiesTaxesCop: 1_500_000, days: 6, parciales: false, trm: 4000, ivaPct: 19, exportItems: [] } })));
  const c = r.customs!; const line = (k: string) => c.lines.find((l) => l.key === k)?.amount;
  assert.equal(line("agenciamientoDeposito"), 746055);
  assert.equal(line("reconocimientoBase"), 87210);
  assert.equal(line("reconocimientoPorLinea"), 9045);
  assert.equal(line("operacionAduanera"), 112815);
  assert.equal(line("bodegaje"), 86670);
  assert.equal(c.subtotal, 1041795);
  assert.equal(c.iva, 197941.05);
  assert.equal(c.subtotalUsd, 260.45);
  assert.equal(r.grandUsd, 693.43);
});

test("customs: discount tier, DHL24 skips storage, online process skips reconocimiento", () => {
  const r = ok(dhlCalc(t, base({ pieces: PIECES, customs: { on: true, tier: 20, dhl24: true, bodegajeWithDhl24: false, onlineProcess: true, lines: 8, dutiesTaxesCop: 0, days: 6, parciales: true, trm: null, ivaPct: 0, exportItems: [] } })));
  assert.deepEqual(r.customs!.lines.map((l) => [l.key, l.amount]), [["agenciamientoDeposito", 596844], ["dhl24DescargueDirecto", 205128], ["procesoEnLinea", 0], ["parciales", 182025]]);
  assert.ok(r.notes.includes("NO_TRM")); assert.ok(r.notes.includes("NO_FUEL"));
});

test("account terms win: oversize and overweight on 102560094; value protection is charged on every account", () => {
  const big = [{ qty: 2, kg: 80, l: 110, w: 50, h: 50 }];
  const a = ok(dhlCalc(t, base({ account: "102560094", pieces: big })));
  assert.equal(a.lines.find((l) => l.key === "oversize")?.amount, 47);
  assert.equal(a.lines.find((l) => l.key === "overweight")?.amount, 127.5);
  const b = ok(dhlCalc(t, base({ account: "4738", pieces: big })));
  assert.equal(b.lines.find((l) => l.key === "oversize")?.amount, 66);
  assert.equal(b.lines.find((l) => l.key === "overweight")?.amount, 0);
  const vp = dhlOptions(t, "4738").find((o) => o.type === "greaterOfFixedOrPercentOfValue")!;
  // Owner, 2026-12-03: the insurance must be a real number on every account (1 % of the value, minimum 17.50).
  assert.equal(vp.exempt, false);
  const c = ok(dhlCalc(t, base({ account: "4738", pieces: PIECES, declaredValueUsd: 5000, options: [{ id: vp.id, n: null }] })));
  assert.equal(c.lines.find((l) => l.key === vp.id)?.amount, 50);
  const low = ok(dhlCalc(t, base({ account: "4738", pieces: PIECES, declaredValueUsd: 1500, options: [{ id: vp.id, n: null }] })));
  assert.equal(low.lines.find((l) => l.key === vp.id)?.amount, 17.5);
  const d = ok(dhlCalc(t, base({ account: "102560094", pieces: PIECES, declaredValueUsd: 5000, options: [{ id: vp.id, n: null }] })));
  assert.equal(d.lines.find((l) => l.key === vp.id)?.amount, 50);
});

test("non-conveyable: 25–70 kg actual, not on an oversize piece; can be unticked", () => {
  const r = ok(dhlCalc(t, base({ pieces: [{ qty: 1, kg: 30, l: 50, w: 40, h: 40 }, { qty: 1, kg: 30, l: 120, w: 20, h: 20 }] })));
  assert.equal(r.lines.find((l) => l.key === "nonConveyable")?.amount, 23.5);
  assert.equal(r.lines.find((l) => l.key === "oversize")?.amount, 33);
  const off = ok(dhlCalc(t, base({ pieces: [{ qty: 1, kg: 30, l: 50, w: 40, h: 40 }], autoOff: ["nonConveyable"] })));
  assert.equal(off.lines.some((l) => l.key === "nonConveyable"), false);
});

test("fuel applies to transport surcharges and demand, not to customs services", () => {
  const opts = dhlOptions(t, "4738");
  const remote = opts.find((o) => o.name === "ENTREGA EN AREA REMOTA")!, formal = opts.find((o) => o.name === "LIBERACIÓN FORMAL")!;
  const r = ok(dhlCalc(t, base({ pieces: [{ qty: 1, kg: 10, l: 10, w: 10, h: 10 }], fuelPct: 10, demandUsdKg: 1, options: [{ id: remote.id, n: null }, { id: formal.id, n: null }] })));
  const freight = r.lines.find((l) => l.key === "freight")!.amount;
  assert.equal(r.lines.find((l) => l.key === remote.id)?.amount, 40.5);
  assert.equal(r.lines.find((l) => l.key === formal.id)?.amount, 187);
  assert.equal(r.fuelBase, Math.round((freight + 40.5 + 10) * 100) / 100);
});

test("blocked: limits, unknown country, Saturday delivery, domestic", () => {
  const codes = (i: Partial<DhlInput>) => { const r = dhlCalc(t, base(i)); return r.ok ? [] : r.errors.map((e) => e.code); };
  assert.deepEqual(codes({ pieces: [{ qty: 4, kg: 800, l: 100, w: 100, h: 100 }] }), ["MAX_SHIPMENT"]);
  assert.deepEqual(codes({ pieces: [{ qty: 1, kg: 1001, l: 100, w: 100, h: 100 }] }), ["MAX_PIECE"]);
  assert.deepEqual(codes({ pieces: [{ qty: 1, kg: 10, l: 301, w: 10, h: 10 }] }), ["MAX_LENGTH"]);
  assert.deepEqual(codes({ origin: "ZZ", pieces: PIECES }), ["COUNTRY"]);
  assert.deepEqual(codes({ origin: "CO", pieces: PIECES }), ["DOMESTIC"]);
  const sat = dhlOptions(t, "4738").find((o) => o.name === "ENTREGA DÍA SÁBADO")!;
  assert.deepEqual(codes({ pieces: [{ qty: 1, kg: 31, l: 10, w: 10, h: 10 }], options: [{ id: sat.id, n: null }] }), ["SATURDAY"]);
});

test("documents up to 2 kg, parcels from 2.5 kg; premium only where the product has it; validity warning", () => {
  const d = ok(dhlCalc(t, base({ shipType: "DOCUMENT", pieces: [{ qty: 1, kg: 1, l: 1, w: 1, h: 1 }] })));
  assert.equal(d.lines[0].amount, t.accounts["4738"].products.IMPORT.documents!["1.0"][2]);
  const p = ok(dhlCalc(t, base({ shipType: "DOCUMENT", pieces: [{ qty: 1, kg: 2.5, l: 1, w: 1, h: 1 }] })));
  assert.ok(p.notes.includes("DOCS_AS_PARCEL"));
  assert.equal(p.lines[0].amount, t.accounts["4738"].products.IMPORT.parcels["2.5"][2]);
  const noPrem = ok(dhlCalc(t, base({ premium: "10:30", pieces: PIECES })));
  assert.equal(noPrem.lines.some((l) => l.key === "premium"), false);
  const prem = ok(dhlCalc(t, base({ premium: "9:00", pieces: PIECES, fuelPct: 20 })));
  assert.equal(prem.lines.find((l) => l.key === "premium")?.amount, 29);
  assert.equal(prem.lines.find((l) => l.key === "fuel")?.amount, 77.96);
  assert.ok(ok(dhlCalc(t, base({ date: "2027-01-02", pieces: PIECES }))).notes.includes("OUT_OF_VALIDITY"));
});

test("estimated increase for next year: 7.70 % on the freight and on what DHL has not published, fuel on top, said in the notes", () => {
  const r = ok(dhlCalc(t, base({ date: "2027-01-15", pieces: PIECES, fuelPct: 20, increasePct: 7.7 })));
  const line = (k: string) => r.lines.find((l) => l.key === k)?.amount;
  assert.equal(r.tableFreight, 327.82);
  assert.equal(line("freight"), 353.06); // 327.82 × 1.077 = 353.0621
  assert.equal(line("oversize"), 35.54); // the account's own 33.00 has no published 2027 value: 33 × 1.077
  assert.equal(line("fuel"), 77.72); // 20 % × (353.06 + 35.54)
  assert.equal(r.transportUsd, 466.32);
  assert.deepEqual(r.notes, ["ESTIMATED_INCREASE"]);
  // Without the increase, the same date only warns that the rate cards are out of date.
  assert.deepEqual(ok(dhlCalc(t, base({ date: "2027-01-15", pieces: PIECES, fuelPct: 20 }))).notes, ["OUT_OF_VALIDITY"]);
});


test("2027 surcharges: DHL's published values replace the 2026 ones, the rest take the increase", () => {
  const id = (name: string) => `p${t.publishedSurchargesUsd.findIndex((p) => p.name === name)}`;
  const names = ["MERCANCIAS PELIGROSAS", "ENTREGA EN AREA REMOTA", "PALLET NO APILABLE", "ENTREGA DÍA SÁBADO", "ALTO RIESGO"];
  const options = names.map((n) => ({ id: id(n), n: n === "PALLET NO APILABLE" ? 2 : null }));
  const one = [{ qty: 1, kg: 10, l: 30, w: 30, h: 30 }];
  const of = (r: ReturnType<typeof ok>, n: string) => r.lines.find((l) => l.key === id(n));
  // 2026: the contract's list as it is.
  const a = ok(dhlCalc(t, base({ pieces: one, options })));
  assert.deepEqual(names.map((n) => of(a, n)?.amount), [157.5, 40.5, 689, 74, 42.5]);
  assert.ok(a.lines.every((l) => l.basis == null));
  // 2027: 170.00, 44.00 (0.80 × 10 kg is less), 2 × 371.50 published; Saturday and high risk are 2026 + 7.70 %.
  const b = ok(dhlCalc(t, base({ pieces: one, options, increasePct: 7.7 })));
  assert.deepEqual(names.map((n) => of(b, n)?.amount), [170, 44, 743, 79.7, 45.77]);
  assert.deepEqual(names.map((n) => of(b, n)?.basis), ["PUBLISHED", "PUBLISHED", "PUBLISHED", "ESTIMATED", "ESTIMATED"]);
  // Remote area by weight once 0.80 × kg passes 44.00.
  const heavy = ok(dhlCalc(t, base({ pieces: [{ qty: 1, kg: 60, l: 30, w: 30, h: 30 }], options: [options[1]], increasePct: 7.7, autoOff: ["nonConveyable"] })));
  assert.equal(of(heavy, "ENTREGA EN AREA REMOTA")?.amount, 48);
  // The published overweight (137.50) does not touch an account with its own amount: 63.75 × 1.077.
  const ow = ok(dhlCalc(t, base({ account: "102560094", pieces: [{ qty: 1, kg: 80, l: 50, w: 50, h: 50 }], increasePct: 7.7 })));
  assert.equal(ow.lines.find((l) => l.key === "overweight")?.amount, 68.66);
  // From 1 January the published values apply by the date alone.
  const c = ok(dhlCalc(t, base({ date: "2027-01-15", pieces: one, options })));
  assert.deepEqual(names.map((n) => of(c, n)?.amount), [170, 44, 743, 74, 42.5]);
});

test("each box is rounded up before adding, as the team's Excel did", () => {
  // The Excel's example: 5 kg, 100 × 45 × 85 cm → volumetric 76.5 → 77 kg.
  const one = ok(dhlCalc(t, base({ origin: "CA", pieces: [{ qty: 1, kg: 5, l: 100, w: 45, h: 85 }] })));
  assert.equal(one.pieces[0].chargeKg, 77); assert.equal(one.chargeableKg, 77);
  // Three equal boxes of 10.2 kg: 10.5 each = 31.5 → 32 (rounding the total once gave 30.6 → 31).
  const three = ok(dhlCalc(t, base({ pieces: [{ qty: 3, kg: 10.2, l: 10, w: 10, h: 10 }] })));
  assert.equal(three.pieces[0].chargeKg, 10.5); assert.equal(three.sumKg, 31.5); assert.equal(three.chargeableKg, 32);
  // Exact weights do not move.
  assert.equal(ok(dhlCalc(t, base({ pieces: [{ qty: 2, kg: 10, l: 10, w: 10, h: 10 }] }))).chargeableKg, 20);
});

test("oversize: longest side over 100 cm, or second-longest over 80 cm", () => {
  const n = (l: number, w: number, h: number) => ok(dhlCalc(t, base({ pieces: [{ qty: 1, kg: 10, l, w, h }] }))).lines.some((x) => x.key === "oversize");
  assert.equal(n(100, 80, 50), false);
  assert.equal(n(101, 50, 50), true);
  assert.equal(n(90, 81, 50), true);
  assert.equal(n(81, 90, 50), true);
  assert.equal(n(90, 80, 80), false);
});

// DHL's own quote on MyDHL, 2026-12-07 (Spain → Uruguay, 3.5 kg, account 4738): transport 320.87 − discount 208.57,
// Demand Surcharge 1.93, fuel 39.69, total 153.92. The fuel is 34.75 % of (112.30 + 1.93).
test("matches DHL's own quote: Spain to Uruguay 3.5 kg, demand 1.93 for the shipment, fuel 34.75 %", () => {
  const r = ok(dhlCalc(t, base({ origin: "ES", dest: "UY", pieces: [{ qty: 1, kg: 3.5, l: 45, w: 25, h: 12 }], fuelPct: 34.75, demandUsd: 1.93, demandUsdKg: 5 })));
  const line = (k: string) => r.lines.find((l) => l.key === k)?.amount;
  assert.equal(line("freight"), 112.3);
  assert.equal(line("demand"), 1.93);
  assert.equal(line("fuel"), 39.69);
  assert.equal(r.transportUsd, 153.92);
});

console.log(process.exitCode ? "DHL calculator: there are failures" : `DHL calculator: ${passed} tests passed`);
