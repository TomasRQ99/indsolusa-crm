// The owner's rule of 2026-12-29 (C-41): the Eságara goes only in the product's unit price; every other cost of the
// sheet passes to the customer at cost. Prices (lib/cost-lines.ts) and the split of the customer's documents
// (lib/price-split.ts), with the real case that brought the rule.   Run: npm run test:esagara
import { pricesForEsagara, passAtCost, productEsagaraPct, saleForEsagara, aloneForEsagara, pricesKept, repriceByCost } from "../src/lib/cost-lines";
import { splitOf, applySplit, readSnap, esagaraForUnit, unitAtEsagara, docSplit } from "../src/lib/price-split";
let bad = 0; const ok = (name: string, cond: boolean, got?: unknown) => { if (!cond) bad++; console.log(cond ? "OK  " : "FAIL", name, cond ? "" : JSON.stringify(got)); };
const sum = (a: number[]) => Math.round(a.reduce((x, y) => x + y * 100, 0)) / 100;

// ---- the real case: 20 × 67.21, shipping 165, taxes 80, packing 25, other 260 ----
const costs = { freightCost: 165, taxCost: 80, customsCost: 0, packingCost: 25, wireCost: 0, creditAmount: 0, otherCosts: 80 + 25 + 260 };
const pass = passAtCost(165, 365);
ok("pass 530", pass === 530, pass);
for (const [pct, unit, goods, total] of [[12.5, 76.81, 1536.2, 2066.2], [15, 79.07, 1581.4, 2111.4], [20, 84.01, 1680.2, 2210.2]] as const) {
  const lines = [{ qty: 20, unitCost: 67.21 }];
  const p = pricesForEsagara(lines, null, pass, pct)!;
  ok(`case ${pct}: alone ${unit}`, aloneForEsagara(67.21, null, pct) === unit, aloneForEsagara(67.21, null, pct));
  ok(`case ${pct}: all-in ${unit + 26.5}`, p[0] === Math.round((unit + 26.5) * 100) / 100, p);
  const sale = Math.round(p[0] * 20 * 100) / 100;
  ok(`case ${pct}: total ${total}`, sale === total, sale);
  const snap = splitOf(costs, [{ qty: 20, unitPrice: p[0], unitCost: 67.21 }])!;
  const sv = applySplit([{ qty: 20, unit: p[0], total: sale }], snap)!;
  ok(`case ${pct}: doc unit ${unit} × 20 = ${goods}`, sv.lines[0].unit === unit && sv.lines[0].total === goods && sv.products === goods, sv.lines);
  ok(`case ${pct}: rows at cost`, JSON.stringify(sv.extras) === JSON.stringify([{ k: "freight", amount: 165 }, { k: "tax", amount: 80 }, { k: "packing", amount: 25 }, { k: "misc", amount: 260 }]), sv.extras);
  ok(`case ${pct}: doc total`, sv.total === total && Math.abs(sv.products + sum(sv.extras.map((x) => x.amount)) - total) < 0.001, sv);
  const back = productEsagaraPct(sale, 1344.2, pass);
  ok(`case ${pct}: box reads ${pct}`, back != null && Math.abs(back - pct) < 0.006, back);
  ok(`case ${pct}: kept when untouched`, pricesKept(sale - pass, 1344.2, back!, false), back);
  // frozen: the snapshot comes back from JSON and prints the same
  const again = applySplit([{ qty: 20, unit: p[0], total: sale }], readSnap(JSON.parse(JSON.stringify(snap))))!;
  ok(`case ${pct}: frozen prints the same`, JSON.stringify(again) === JSON.stringify(sv));
}
// The draft as it is today (110.25 all-in, untouched): product row = what is left, rows at cost
{
  const snap = splitOf(costs, [{ qty: 20, unitPrice: 110.25, unitCost: 67.21 }])!;
  const sv = applySplit([{ qty: 20, unit: 110.25, total: 2205 }], snap)!;
  ok("the draft as it was: 83.75 × 20 = 1675", sv.lines[0].unit === 83.75 && sv.products === 1675 && sv.total === 2205, sv);
  ok("the draft as it was: box 19.75", productEsagaraPct(2205, 1344.2, 530) === 19.75, productEsagaraPct(2205, 1344.2, 530));
}
// ---- cents: 7 units, pass 270 (38.5714 per unit) ----
{
  const c = { freightCost: 165, taxCost: 80, packingCost: 25, otherCosts: 105 };
  const p = pricesForEsagara([{ qty: 7, unitCost: 67.21 }], null, 270, 15)!;
  ok("cents: all-in 79.07 + 38.57", p[0] === 117.64, p);
  const sale = 823.48;
  const sv = applySplit([{ qty: 7, unit: p[0], total: sale }], splitOf(c, [{ qty: 7, unitPrice: p[0], unitCost: 67.21 }]))!;
  ok("cents: unit stays 79.07, × 7 = 553.49", sv.lines[0].unit === 79.07 && sv.products === 553.49, sv.lines);
  ok("cents: tax and packing at cost, freight takes −0.01", JSON.stringify(sv.extras) === JSON.stringify([{ k: "freight", amount: 164.99 }, { k: "tax", amount: 80 }, { k: "packing", amount: 25 }]), sv.extras);
  ok("cents: total", sv.total === sale && Math.abs(sv.products + sum(sv.extras.map((x) => x.amount)) - sale) < 0.001);
}
// ---- three products, other currency, wire, credit ----
{
  const lines = [{ qty: 3, unitCost: 1200 }, { qty: 10, unitCost: 45.5 }, { qty: 1, unitCost: 9800 }];
  const fx = 0.2512; // another currency → USD
  const c = { freightCost: 310, taxCost: 0, customsCost: 52, packingCost: 20, wireCost: 60, creditAmount: 40, otherCosts: 52 + 20 + 60 + 15 - 40 };
  const pass = passAtCost(c.freightCost, c.otherCosts); // 417
  const p = pricesForEsagara(lines, fx, pass, 22)!;
  const withP = lines.map((l, n) => ({ ...l, unitPrice: p[n] }));
  const sale = sum(withP.map((l) => Math.round(l.qty * l.unitPrice * 100) / 100));
  const sv = applySplit(withP.map((l) => ({ qty: l.qty, unit: l.unitPrice, total: Math.round(l.qty * l.unitPrice * 100) / 100 })), splitOf(c, withP))!;
  ok("multi: each unit = cost × fx ÷ 0.78", sv.lines.every((l, n) => l.unit === aloneForEsagara(lines[n].unitCost, fx, 22)), [sv.lines, lines.map((l) => aloneForEsagara(l.unitCost, fx, 22))]);
  ok("multi: unit × qty = row", sv.lines.every((l, n) => Math.abs(l.unit * lines[n].qty - l.total) < 0.001));
  const ex = Object.fromEntries(sv.extras.map((x) => [x.k, x.amount]));
  ok("multi: customs, packing, wire, misc at cost", ex.customs === 52 && ex.packing === 20 && ex.wire === 60 && ex.misc === 15, ex);
  ok("multi: freight = 310 − credit 40 ± cents", Math.abs(ex.freight - 270) < 0.15, ex.freight);
  ok("multi: total", Math.abs(sv.products + sum(sv.extras.map((x) => x.amount)) - sale) < 0.001 && sv.total === sale, [sv.total, sale]);
  const supUsd = sum(lines.map((l) => Math.round(l.qty * l.unitCost * fx * 1e6) / 1e6));
  const back = productEsagaraPct(sale, Math.round(supUsd * 100) / 100, pass)!;
  ok("multi: box reads ~22", Math.abs(back - 22) < 0.5, back);
  // partial invoice: 1 of the 3 first products
  const inv = docSplit([{ qty: 1, unitPrice: p[0] }], readSnap(JSON.parse(JSON.stringify(splitOf(c, withP)))), "ES")!;
  ok("invoice (part): same unit price as the quote", inv.lines[0].unit === sv.lines[0].unit, inv);
  ok("invoice (part): adds up", Math.abs(inv.lines[0].total + sum(inv.extras.map((x) => x.amount)) - p[0]) < 0.001, inv);
}
// ---- credit covers the other costs → no split ----
ok("credit covers: no split", splitOf({ freightCost: 50, creditAmount: 80, otherCosts: -80 }, [{ qty: 2, unitPrice: 100, unitCost: 70 }]) === null);
// ---- nothing but the product → no split ----
ok("no other costs: no split", splitOf({ freightCost: 0, otherCosts: 0 }, [{ qty: 2, unitPrice: 100, unitCost: 70 }]) === null);
// ---- a product without cost: split by shares ----
{
  const s = splitOf({ freightCost: 100, otherCosts: 0 }, [{ qty: 2, unitPrice: 300, unitCost: null }, { qty: 1, unitPrice: 400, unitCost: 250 }])!;
  const sv = applySplit([{ qty: 2, unit: 300, total: 600 }, { qty: 1, unit: 400, total: 400 }], s)!;
  ok("no cost on one: still splits, freight 100, total 1000", sv.extras[0].amount === 100 && sv.total === 1000 && sv.products === 900, sv);
}
// ---- version 1 snapshots print as before ----
{
  const v1 = readSnap({ v: 1, product: 0.85593853, parts: [{ k: "freight", share: 0.08803756 }, { k: "tax", share: 0.04268488 }, { k: "packing", share: 0.01333903 }] })!;
  const sv = applySplit([{ qty: 20, unit: 110.25, total: 2205 }], v1)!;
  ok("v1: 94.37 / 194.09 / 94.10 / 29.41", sv.lines[0].unit === 94.37 && JSON.stringify(sv.extras.map((x) => x.amount)) === "[194.09,94.1,29.41]", sv);
}
// ---- COP document ----
{
  const snap = splitOf(costs, [{ qty: 20, unitPrice: 105.57, unitCost: 67.21 }])!;
  const trm = 3406.91; const unit = Math.round(105.57 * trm);
  const sv = applySplit([{ qty: 20, unit, total: unit * 20 }], snap, "COP")!;
  ok("COP: whole pesos, adds up", Number.isInteger(sv.lines[0].unit) && sv.products + sv.extras.reduce((a, x) => a + x.amount, 0) === unit * 20, sv);
  ok("COP: unit ≈ 79.07 × TRM", Math.abs(sv.lines[0].unit - 79.07 * trm) < 2, sv.lines[0].unit);
}
// ---- market price tool ----
{
  const sc = { supplierUsd: 1344.2, freight: 165, tax: 80, customs: 0, packing: 25, wire: 0, misc: 260, credit: 0 };
  const e = esagaraForUnit(67.21, sc, 92, true)!;
  ok("market: 92 alone → 26.95 %", Math.abs(e - (1 - 67.21 / 92) * 100) < 1e-9, e);
  ok("market: mirror", unitAtEsagara(67.21, sc, e, true) === 92, unitAtEsagara(67.21, sc, e, true));
  const e2 = esagaraForUnit(67.21, sc, 110.25, false)!;
  ok("market: 110.25 all-in → 19.75 %", Math.abs(e2 - 19.749) < 0.01, e2);
}
// ---- typed total still spreads ----
ok("typed total 2205 → 110.25", repriceByCost([{ qty: 20, unitPrice: 0, unitCost: 67.21 }], 2205)[0] === 110.25);
ok("sale for 15 %", saleForEsagara(1344.2, 530, 15) === 2111.41, saleForEsagara(1344.2, 530, 15));
ok("no product cost: no price", saleForEsagara(0, 530, 15) === null && pricesForEsagara([{ qty: 1, unitCost: null }], null, 530, 15) === null);
console.log(bad ? `\n${bad} FAILED` : "\nall passed");
process.exit(bad ? 1 : 0);
