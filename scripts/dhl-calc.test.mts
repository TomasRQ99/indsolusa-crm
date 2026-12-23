// Unit tests of the DHL cost calculator (src/lib/dhl-calc.ts) against the 2026 and the 2027 rate cards. The expected
// amounts are typed here from DHL's own sheets (and, for 2026, from the owner's table), never read back from the file.
// Run: npm run test:dhl
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { dhlCalc, dhlCustomsTier, dhlDiscount, dhlFreight, dhlNames, dhlOptions, dhlProduct, dhlZone, fuelAppliesTo, roundChargeable, type DhlInput, type DhlTariff } from "../src/lib/dhl-calc";

const load = (f: string) => JSON.parse(readFileSync(path.join(process.cwd(), "prisma", "data", f), "utf8")) as DhlTariff;
const t = load("dhl-tarifas.json"), t27 = load("dhl-tarifas-2027.json");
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
  // Inside Colombia there is a rate card from 2027 on; inside any other country there is none.
  assert.equal(dhlProduct("CO", "CO"), "DOMESTIC");
  assert.equal(dhlProduct("US", "US"), null);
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
  // The 2026 cards have no rate inside Colombia; inside another country DHL gave us none at all.
  assert.deepEqual(codes({ origin: "CO", pieces: PIECES }), ["NO_DOMESTIC"]);
  assert.deepEqual(codes({ origin: "US", dest: "US", pieces: PIECES }), ["DOMESTIC"]);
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

// ---------- 2027: DHL's rate cards of the year (owner, 2026-12-23) ----------
const base27 = (over: Partial<DhlInput>): DhlInput => base({ date: "2027-02-01", ...over });
const id27 = (name: string) => `p${t27.publishedSurchargesUsd.findIndex((p) => p.name === name)}`;
const one10 = [{ qty: 1, kg: 10, l: 30, w: 30, h: 30 }];

// Freight only, to the cent, as DHL's 2027 sheets print it (above 70 kg: the 70 kg price plus the per-kilo adders).
const FREIGHT_27: [string, "IMPORT" | "EXPORT" | "THIRD_COUNTRY", string, number, number][] = [
  ["3236", "EXPORT", "1", 0.5, 57.26],
  ["3236", "EXPORT", "4", 10, 307.37],
  ["3236", "EXPORT", "8", 70, 2466.1],
  ["3236", "EXPORT", "4", 73, 1310.93], // 1,254.41 + 3 × 18.84
  ["4738", "IMPORT", "3", 0.5, 49.84],
  ["4738", "IMPORT", "3", 42, 355.46],
  ["4738", "IMPORT", "8", 70, 1381.68],
  ["4738", "IMPORT", "6", 350, 3666.62], // 796.42 + 230 × 10.09 + 50 × 10.99
  ["102560094", "IMPORT", "3", 12.5, 120.05],
  ["102560094", "IMPORT", "2", 120, 506.15], // 307.65 + 50 × 3.97
  ["4738", "THIRD_COUNTRY", "C", 25, 274.85],
  ["4738", "THIRD_COUNTRY", "D", 70, 833.8],
  ["4738", "THIRD_COUNTRY", "D", 310, 3412.5], // 833.80 + 230 × 10.70 + 10 × 11.77
];
for (const [acct, product, zone, kg, usd] of FREIGHT_27) {
  test(`2027 freight ${acct} ${product} zone ${zone} ${kg} kg`, () => assert.equal(dhlFreight(t27.accounts[acct].products[product], zone, kg), usd));
}

test("2027 documents and envelope of the export card; premium 9:00 / 10:30 / 12:00", () => {
  const exp = t27.accounts["3236"].products.EXPORT;
  assert.equal(dhlFreight(exp, "1", 0.5, "DOCUMENT"), 40.36);
  assert.deepEqual(exp.premium, { "9:00": 31.5, "10:30": 19, "12:00": 11.5 });
  assert.deepEqual(t27.accounts["4738"].products.IMPORT.premium, { "9:00": 31.5, "12:00": 11.5 });
  assert.deepEqual([dhlDiscount(t27, "3236", "EXPORT"), dhlDiscount(t27, "4738", "IMPORT"), dhlDiscount(t27, "4738", "THIRD_COUNTRY"), dhlDiscount(t27, "102560094", "IMPORT"), dhlDiscount(t27, "102560094", "DOMESTIC")], [40, 65, 65, 73, 40]);
});

test("2027 zones: eight; the new zone 4 is Central America, the old zones 4 to 7 move up one, 1 to 3 stay", () => {
  const CENTRAL = ["CR", "SV", "GT", "HN", "NI"];
  for (const c of CENTRAL) assert.equal(t27.zones.tdi.countries[c]?.zone, 4, c);
  for (const [code, was] of Object.entries(t.zones.tdi.countries)) {
    const now = t27.zones.tdi.countries[code];
    if (!now || CENTRAL.includes(code)) continue;
    assert.equal(now.zone, was.zone >= 4 ? was.zone + 1 : was.zone, code);
  }
  for (const p of ["EXPORT"] as const) assert.deepEqual(t27.accounts["3236"].products[p].zoneLabels, ["1", "2", "3", "4", "5", "6", "7", "8"]);
  assert.equal(dhlZone(t27, "IMPORT", "US", "CO", false), "3");
  assert.equal(dhlZone(t27, "IMPORT", "US", "CO", true), "2");
  assert.equal(dhlZone(t27, "EXPORT", "CO", "CR", false), "4");
  // Third country: the same zones and matrix as 2026.
  assert.deepEqual(t27.zones.thirdCountry.matrix, t.zones.thirdCountry.matrix);
  assert.equal(dhlZone(t27, "THIRD_COUNTRY", "DE", "MX", false), "D");
});

test("2027 full shipment: 4738 IMPORT from US (zone 3), two pieces, fuel 20 %, no notes", () => {
  const r = ok(dhlCalc(t27, base27({ pieces: PIECES, fuelPct: 20 })));
  assert.equal(r.zone, "3"); assert.equal(r.chargeableKg, 42); assert.equal(r.currency, "USD");
  const line = (k: string) => r.lines.find((l) => l.key === k);
  assert.equal(line("freight")?.amount, 355.46);
  assert.equal(line("oversize")?.amount, 33); // the account's own amount, under its 2027 name
  assert.equal(line("oversize")?.name, "MANEJO ADICIONAL - DIMENSIÓN");
  assert.equal(line("fuel")?.amount, 77.69); // 20 % × (355.46 + 33.00)
  assert.equal(line("fuel")?.name, "RECARGO POR COMBUSTIBLE");
  assert.equal(r.transportUsd, 466.15);
  assert.equal(r.increasePct, 0); assert.deepEqual(r.notes, []);
  assert.ok(r.lines.every((l) => l.basis == null));
  // The estimated increase is not for a year whose cards are loaded: the caller sends 0. A date outside warns.
  assert.deepEqual(ok(dhlCalc(t27, base27({ date: "2028-01-05", pieces: PIECES, fuelPct: 20 }))).notes, ["OUT_OF_VALIDITY"]);
});

test("2027 automatic surcharges: each card's own terms; the published list where the card has none", () => {
  const big = [{ qty: 2, kg: 80, l: 110, w: 50, h: 50 }];
  const a = ok(dhlCalc(t27, base27({ account: "102560094", pieces: big })));
  assert.equal(a.lines.find((l) => l.key === "oversize")?.amount, 51); // published 25.50 × 2
  assert.equal(a.lines.find((l) => l.key === "overweight")?.amount, 137.5); // half of the published 137.50, × 2
  const b = ok(dhlCalc(t27, base27({ account: "4738", pieces: big })));
  assert.equal(b.lines.find((l) => l.key === "oversize")?.amount, 66); // the card's 33.00 × 2
  assert.equal(b.lines.find((l) => l.key === "overweight")?.amount, 0);
  assert.equal(b.lines.find((l) => l.key === "overweight")?.exempt, true);
  const nc = ok(dhlCalc(t27, base27({ pieces: [{ qty: 1, kg: 30, l: 50, w: 40, h: 40 }] })));
  assert.equal(nc.lines.find((l) => l.key === "nonConveyable")?.amount, 25.5);
  assert.equal(nc.lines.find((l) => l.key === "nonConveyable")?.name, "MANEJO ADICIONAL - PESO");
});

test("2027 published list: insurance 19.00 or 1 %, high risk per kilo, remote area, dangerous goods", () => {
  const vp = dhlOptions(t27, "4738", "IMPORT").find((o) => o.type === "greaterOfFixedOrPercentOfValue")!;
  assert.equal(vp.exempt, false); assert.equal(vp.id, id27("PROTECCIÓN DEL VALOR DEL ENVÍO"));
  const ins = (usd: number) => ok(dhlCalc(t27, base27({ pieces: one10, declaredValueUsd: usd, options: [{ id: vp.id, n: null }] }))).lines.find((l) => l.key === vp.id)?.amount;
  assert.equal(ins(5000), 50); assert.equal(ins(1500), 19);
  const of = (kg: number, name: string) => ok(dhlCalc(t27, base27({ pieces: [{ qty: 1, kg, l: 10, w: 10, h: 10 }], autoOff: ["nonConveyable"], options: [{ id: id27(name), n: null }] }))).lines.find((l) => l.key === id27(name))?.amount;
  assert.equal(of(10, "ALTO RIESGO"), 23.5); // 2.35 per kilo in 2027 (it was 42.50 per shipment)
  assert.equal(of(0.5, "ALTO RIESGO"), 2.35); // the minimum
  assert.equal(of(10, "ENTREGA EN AREA REMOTA"), 44);
  assert.equal(of(60, "ENTREGA EN AREA REMOTA"), 48);
  assert.equal(of(10, "MERCANCIAS PELIGROSAS"), 170);
});

test("2027 GoGreen Plus: per kilo by region; the 73 % card does not pay it and has its own 0.50 per kilo", () => {
  const names = dhlNames(t27), gg = id27(names.goGreen);
  const from = (origin: string) => ok(dhlCalc(t27, base27({ origin, pieces: one10, options: [{ id: gg, n: null }] }))).lines.find((l) => l.key === gg)?.amount;
  assert.equal(from("US"), 5); // Américas → Américas 0.50
  assert.equal(from("DE"), 6.4); // Europa → Américas 0.64
  assert.equal(from("CN"), 7.6); // Asia → Américas 0.76
  const own = dhlOptions(t27, "102560094", "IMPORT");
  assert.equal(own.find((o) => o.id === gg)?.exempt, true);
  assert.equal(own.find((o) => o.id === "a:goGreenReduced")?.name, "GOGREEN PLUS - REDUCCIÓN DE CARBONO (ACUERDO DE LA CUENTA)");
  assert.equal(dhlOptions(t27, "4738", "IMPORT").some((o) => o.id === "a:goGreenReduced"), false);
  const r = ok(dhlCalc(t27, base27({ account: "102560094", pieces: one10, options: [{ id: gg, n: null }, { id: "a:goGreenReduced", n: null }] })));
  assert.equal(r.lines.find((l) => l.key === gg)?.amount, 0);
  assert.equal(r.lines.find((l) => l.key === "a:goGreenReduced")?.amount, 5);
});

test("2027 renames: the fuel setting of a surcharge follows its new name", () => {
  const ren = t27.renamedFrom ?? {};
  assert.equal(ren["MANEJO ADICIONAL - DIMENSIÓN"], "PIEZA EXCEDIDA DE TAMAÑO");
  assert.equal(fuelAppliesTo("MANEJO ADICIONAL - DIMENSIÓN", {}, ren), true);
  assert.equal(fuelAppliesTo("MANEJO ADICIONAL - DIMENSIÓN", { "PIEZA EXCEDIDA DE TAMAÑO": false }, ren), false);
  assert.equal(fuelAppliesTo("MANEJO ADICIONAL - EMPAQUE", {}, ren), true);
  assert.equal(fuelAppliesTo("DECLARACIÓN MULTILÍNEA", {}, ren), false);
  // Every surcharge the calculator works out by itself is in the year's list under the year's name.
  const names = dhlNames(t27);
  for (const k of ["oversize", "overweight", "nonConveyable", "fuel", "saturday", "goGreen"] as const) assert.ok(t27.publishedSurchargesUsd.some((p) => p.name === names[k]), k);
  // An id is a position in ONE year's list (DHL added three services in 2027 and the rest moved down): a tick is
  // carried from one year to the other by the name, never by the id.
  const at = (x: DhlTariff, name: string) => x.publishedSurchargesUsd.findIndex((p) => p.name === name);
  assert.equal(at(t, "LIBERACIÓN FORMAL"), 21); assert.equal(at(t27, "LIBERACIÓN FORMAL"), 24);
  assert.deepEqual(["VERIFIED DELIVERY", "AMBIENT INSULATED", "AMBIENT EXTREME"].map((n) => at(t, n)), [-1, -1, -1]);
});

test("2027 customs: the tariff already carries our 30 %, whatever the level in the settings", () => {
  assert.equal(dhlCustomsTier(t27, 0), 30); assert.equal(dhlCustomsTier(t27, 45), 30); assert.equal(dhlCustomsTier(t, 20), 20);
  for (const tier of [0, 20, 30]) {
    const r = ok(dhlCalc(t27, base27({ pieces: PIECES, fuelPct: 20, customs: { on: true, tier, dhl24: false, bodegajeWithDhl24: false, onlineProcess: false, lines: 8, dutiesTaxesCop: 1_500_000, days: 6, parciales: false, trm: 4000, ivaPct: 19, exportItems: [] } })));
    const c = r.customs!; const line = (k: string) => c.lines.find((l) => l.key === k)?.amount;
    assert.equal(line("agenciamientoDeposito"), 562464);
    assert.equal(line("reconocimientoBase"), 93915);
    assert.equal(line("reconocimientoPorLinea"), 9720); // 3 lines over the fifth × 3,240
    assert.equal(line("operacionAduanera"), 121500); // 2 % of 1,500,000 is under the minimum
    assert.equal(line("bodegaje"), 91125); // 3 days × (20,925 + 225 × 42 kg)
    assert.equal(c.subtotal, 878724);
    assert.equal(c.iva, 166957.56);
    assert.equal(c.subtotalUsd, 219.68);
    assert.equal(r.grandUsd, 685.83); // 466.15 + 219.68
  }
  const d = ok(dhlCalc(t27, base27({ pieces: PIECES, customs: { on: true, tier: 0, dhl24: true, bodegajeWithDhl24: false, onlineProcess: true, lines: 8, dutiesTaxesCop: 0, days: 6, parciales: true, trm: null, ivaPct: 0, exportItems: [] } })));
  assert.deepEqual(d.customs!.lines.map((l) => [l.key, l.amount]), [["agenciamientoDeposito", 562464], ["dhl24DescargueDirecto", 193315.5], ["procesoEnLinea", 0], ["parciales", 196020]]);
  const e = ok(dhlCalc(t27, base27({ origin: "CO", dest: "US", account: "3236", pieces: one10, customs: { on: true, tier: 0, dhl24: false, bodegajeWithDhl24: false, onlineProcess: false, lines: 0, dutiesTaxesCop: 0, days: 0, parciales: false, trm: null, ivaPct: 0, exportItems: ["agenciamientoExportacion", "certificadoOrigen"] } })));
  assert.deepEqual(e.customs!.lines.map((l) => l.amount), [57.5, 31]);
});

// ---------- 2027: inside Colombia, in pesos ----------
const dom = (over: Partial<DhlInput>): DhlInput => base27({ origin: "CO", dest: "CO", account: "102560094", originArea: "BOG", destArea: "MDE", trm: 4000, ...over });

test("inside Colombia: the cities give the zone (A the same city, B between cities, C the two pairs DHL names)", () => {
  const z = (from: string, to: string) => dhlZone(t27, "DOMESTIC", "CO", "CO", false, { from, to });
  assert.equal(z("BOG", "BOG"), "A"); assert.equal(z("MDE", "MDE"), "A");
  assert.equal(z("BOG", "MDE"), "B"); assert.equal(z("CLO", "BGA"), "B");
  assert.equal(z("CTG", "BAQ"), "C"); assert.equal(z("BAQ", "CTG"), "C"); assert.equal(z("PEI", "MZL"), "C");
  assert.equal(z("CO", "CO"), "B"); assert.equal(z("BOG", "CO"), "B"); // «Resto de Colombia»
  assert.equal(z("BOG", "XXX"), null);
});

test("inside Colombia: freight in pesos as DHL's sheet prints it, half kilos all the way up", () => {
  const dt = t27.accounts["102560094"].products.DOMESTIC;
  assert.deepEqual(["A", "B", "C"].map((zn) => dhlFreight(dt, zn, 0.5)), [10743, 14120, 12096]);
  assert.deepEqual(["A", "B", "C"].map((zn) => dhlFreight(dt, zn, 70)), [110038, 285391, 197665]);
  assert.equal(dhlFreight(dt, "B", 12.5), 67006);
  assert.equal(dhlFreight(dt, "A", 30.5), 62828);
  assert.equal(dhlFreight(dt, "B", 80), 323371); // 285,391 + 20 half kilos × 1,899
  const r = ok(dhlCalc(t27, dom({ pieces: [{ qty: 1, kg: 12.3, l: 10, w: 10, h: 10 }] })));
  assert.equal(r.product, "DOMESTIC"); assert.equal(r.zone, "B"); assert.equal(r.currency, "COP"); assert.equal(r.chargeableKg, 12.5);
  assert.equal(r.lines.find((l) => l.key === "freight")?.amount, 67006);
  assert.equal(r.transportLocal, 67006); assert.equal(r.trm, 4000);
  assert.equal(r.transportUsd, 16.75); assert.equal(r.grandUsd, 16.75); // 67,006 ÷ 4,000
  assert.deepEqual(r.notes, ["NO_FUEL"]);
  // 30.2 kg: 30.5 inside Colombia (the table has a row every half kilo); 31 everywhere else.
  assert.equal(ok(dhlCalc(t27, dom({ destArea: "BOG", pieces: [{ qty: 1, kg: 30.2, l: 10, w: 10, h: 10 }], autoOff: ["nonConveyable"] }))).lines[0].amount, 62828);
  assert.equal(ok(dhlCalc(t27, base27({ pieces: [{ qty: 1, kg: 30.2, l: 10, w: 10, h: 10 }] }))).chargeableKg, 31);
});

test("inside Colombia: fuel on the pesos, surcharges of the peso list, dollars typed go through the TRM", () => {
  const opts = dhlOptions(t27, "102560094", "DOMESTIC");
  assert.ok(opts.filter((o) => !o.id.startsWith("a:")).every((o) => /^c\d+$/.test(o.id)));
  const vp = opts.find((o) => o.type === "greaterOfFixedOrPercentOfValue")!;
  const r = ok(dhlCalc(t27, dom({ pieces: [{ qty: 1, kg: 12.3, l: 120, w: 10, h: 10 }], fuelPct: 10, declaredValueUsd: 5000, demandUsd: 50, demandUsdKg: 2, options: [{ id: vp.id, n: null }, { id: "a:goGreenReduced", n: null }], customs: { on: true, tier: 0, dhl24: false, bodegajeWithDhl24: false, onlineProcess: false, lines: 0, dutiesTaxesCop: 0, days: 0, parciales: false, trm: 4000, ivaPct: 19, exportItems: [] } })));
  const line = (k: string) => r.lines.find((l) => l.key === k)?.amount;
  assert.equal(line("freight"), 67006);
  assert.equal(line("oversize"), 65541); // peso list, per piece
  assert.equal(line(vp.id), 200000); // 1 % of USD 5,000 × 4,000
  assert.equal(line("a:goGreenReduced"), 25000); // 12.5 kg × USD 0.50 × 4,000
  assert.equal(line("demand"), undefined); // no demand surcharge inside Colombia
  assert.equal(line("fuel"), 13254.7); // 10 % × (67,006 + 65,541)
  assert.equal(r.transportLocal, 370801.7);
  assert.equal(r.transportUsd, 92.7);
  assert.equal(r.customs, null); // nothing to clear through customs
  const low = ok(dhlCalc(t27, dom({ pieces: one10, declaredValueUsd: 100, options: [{ id: vp.id, n: null }] })));
  assert.equal(low.lines.find((l) => l.key === vp.id)?.amount, 10000); // the minimum, in pesos
  // The option ids of the dollar list mean nothing on a card in pesos.
  assert.equal(ok(dhlCalc(t27, dom({ pieces: one10, options: [{ id: id27("MERCANCIAS PELIGROSAS"), n: null }] }))).lines.length, 1);
});

test("inside Colombia: blocked without the two cities or the TRM; the TRM of the customs block is taken too", () => {
  const codes = (i: Partial<DhlInput>) => { const r = dhlCalc(t27, dom({ pieces: one10, ...i })); return r.ok ? [] : r.errors.map((e) => e.code); };
  assert.deepEqual(codes({ originArea: "" }), ["AREA"]);
  assert.deepEqual(codes({ originArea: "", destArea: "ZZZ" }), ["AREA"]);
  assert.deepEqual(codes({ trm: null }), ["TRM"]);
  assert.deepEqual(codes({ account: "4738" }), ["ACCOUNT"]);
  assert.deepEqual(codes({}), []);
  const c = base27({}).customs;
  assert.equal(ok(dhlCalc(t27, dom({ pieces: one10, trm: null, customs: { ...c, trm: 4200 } }))).trm, 4200);
});

console.log(process.exitCode ? "DHL calculator: there are failures" : `DHL calculator: ${passed} tests passed`);
