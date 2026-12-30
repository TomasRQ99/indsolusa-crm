// The rule (owner, 2026-11-19, confirmed again on 2026-12-29, C-42): the Eságara is applied to ALL the costs of the
// sheet, the product and everything else (shipping, taxes, customs, packing, bank wire, other):
//   price = total cost ÷ (1 − Eságara %)
// While C-41 was live (from 2026-12-29 14:33 until C-42 was published on 2026-12-30) it went on the product only;
// the owner withdrew it on the evening of the 29th ("i made a mistake... the esagra is applied to all our costs such
// as shipping and the cost of the item"). These checks pin the rule with the real case that brought the question,
// the split of the customer's documents (the same Eságara on every row) and the one thing kept from C-41: a quote
// presented while it was live prints as it was presented.
// Run: npm run test:esagara
import { priceForEsagara, esagaraPctOf, pricesKept, repriceByCost, typedPrice, typedPriceMoves } from "../src/lib/cost-lines";
import { splitOf, applySplit, readSnap, docSplit, quoteSnap, poAllIn, splitLabel, sheetTotal, productCarry, esagaraForUnit, unitAtEsagara, type SplitSnap } from "../src/lib/price-split";
let bad = 0, n = 0; const ok = (name: string, cond: boolean, got?: unknown) => { n++; if (!cond) bad++; console.log(cond ? "OK  " : "FAIL", name, cond ? "" : JSON.stringify(got)); };
const sum = (a: number[]) => Math.round(a.reduce((x, y) => x + Math.round(y * 100), 0)) / 100;
const r2 = (x: number) => Math.round(x * 100) / 100;

// ---- the real case: 20 × 67.21, shipping 165, taxes 80, packing 25, other 260 → total cost 1,874.20 ----
const SUP = 1344.2, FREIGHT = 165, OTHER = 80 + 25 + 260, COST = 1874.2;
ok("total cost 1,874.20", r2(SUP + FREIGHT + OTHER) === COST);
const sheet = { supplierUsd: SUP, freightCost: FREIGHT, taxCost: 80, customsCost: 0, packingCost: 25, otherCosts: OTHER };
// [Eságara %, price the rule gives, all-in price per unit, total of the 20 units, product alone on the document,
//  and the rows the customer sees: shipping, duties and taxes, packing]
const REAL = [
  [12.5, 2141.94, 107.1, 2142, 91.67, [188.59, 91.44, 28.57]],
  [15, 2204.94, 110.25, 2205, 94.37, [194.09, 94.1, 29.41]],
  [20, 2342.75, 117.14, 2342.8, 100.26, [206.31, 100.03, 31.26]],
] as const;
for (const [pct, price, unit, total, alone, rows] of REAL) {
  ok(`case ${pct}: price = total cost ÷ (1 − ${pct} %) = ${price}`, priceForEsagara(COST, pct) === price, priceForEsagara(COST, pct));
  const p = repriceByCost([{ qty: 20, unitPrice: 0, unitCost: 67.21 }], price);
  ok(`case ${pct}: ${unit} per unit, all-in`, p[0] === unit, p);
  const sale = r2(p[0] * 20);
  ok(`case ${pct}: the 20 units add up to ${total}`, sale === total, sale);
  // The Eságara is over ALL the costs: what the sale leaves ÷ the sale reads the % that was typed.
  ok(`case ${pct}: the box reads ${pct} again`, esagaraPctOf(sale, COST) === pct, esagaraPctOf(sale, COST));
  ok(`case ${pct}: saved untouched, the prices stay`, pricesKept(sale, COST, pct, false));
  ok(`case ${pct}: Eságara in money = sale − total cost`, r2(sale - COST) > 0 && Math.abs((sale - COST) / sale - pct / 100) < 0.0001, r2(sale - COST));
  // The customer's document: the same Eságara on every row.
  const snap = splitOf(sheet)!;
  ok(`case ${pct}: snapshot is version 1`, snap.v === 1 && snap.alone === undefined, snap);
  const sv = applySplit([{ qty: 20, unit: p[0], total: sale }], snap)!;
  ok(`case ${pct}: product alone ${alone} × 20`, sv.lines[0].unit === alone && sv.lines[0].total === r2(alone * 20) && sv.products === r2(alone * 20), sv.lines);
  ok(`case ${pct}: rows ${rows.join(" / ")}`, JSON.stringify(sv.extras) === JSON.stringify([{ k: "freight", amount: rows[0] }, { k: "tax", amount: rows[1] }, { k: "packing", amount: rows[2] }]), sv.extras);
  ok(`case ${pct}: the document adds up to ${total}`, sv.total === total && sum([sv.products, ...sv.extras.map((x) => x.amount)]) === total, sv);
  // Every row carries the Eságara: each one is its cost ÷ (1 − %), to a few cents (unit prices go to the cent).
  ok(`case ${pct}: shipping is 165 ÷ (1 − %), not 165`, Math.abs(sv.extras[0].amount - 165 / (1 - pct / 100)) < 0.25 && sv.extras[0].amount > 165, sv.extras[0]);
  ok(`case ${pct}: taxes are 80 ÷ (1 − %), not 80`, Math.abs(sv.extras[1].amount - 80 / (1 - pct / 100)) < 0.25 && sv.extras[1].amount > 80, sv.extras[1]);
  ok(`case ${pct}: packing is 25 ÷ (1 − %), not 25`, Math.abs(sv.extras[2].amount - 25 / (1 - pct / 100)) < 0.25 && sv.extras[2].amount > 25, sv.extras[2]);
  // Bank wire and «Otros» are never named to the customer: they stay inside the product's row.
  ok(`case ${pct}: no row for bank wire or other`, sv.extras.every((x) => x.k !== "wire" && x.k !== "misc"));
  ok(`case ${pct}: the product row carries «Otros» with its Eságara`, Math.abs(sv.products - (SUP + 260) / (1 - pct / 100)) < 0.25, sv.products);
  // Frozen on the quote when presented: it comes back from JSON and prints the same.
  ok(`case ${pct}: frozen prints the same`, JSON.stringify(applySplit([{ qty: 20, unit: p[0], total: sale }], readSnap(JSON.parse(JSON.stringify(snap))))) === JSON.stringify(sv));
}

// ---- "applied to all our costs such as shipping": a cost that goes up moves the price with the Eságara on it ----
{
  const before = priceForEsagara(COST, 15)!, after = priceForEsagara(COST + 100, 15)!;
  ok("100 more of shipping moves the price 117.65 (100 ÷ 0.85), not 100", r2(after - before) === 117.65, r2(after - before));
  const before2 = priceForEsagara(COST, 15)!, after2 = priceForEsagara(COST + 67.21, 15)!;
  ok("one more unit of product moves it the same way (67.21 ÷ 0.85 = 79.07)", r2(after2 - before2) === 79.07, r2(after2 - before2));
  ok("no cost, no price", priceForEsagara(0, 15) === null && priceForEsagara(COST, null) === null && priceForEsagara(COST, 96) === null && priceForEsagara(COST, -1) === null);
  ok("0 % sells at cost", priceForEsagara(COST, 0) === COST);
  ok("cost 355 at 30 % → 507.14", priceForEsagara(355, 30) === 507.14);
}

// ---- a draft saved during the hours of C-41 (105.57 per unit, 2,111.40): nothing moves by itself ----
{
  const sale = 2111.4;
  ok("the draft's box reads 11.23 % (what that price leaves over all the costs)", esagaraPctOf(sale, COST) === 11.23, esagaraPctOf(sale, COST));
  ok("saved untouched, it keeps 2,111.40", pricesKept(sale, COST, 11.23, false));
  ok("typing 15 moves it", !pricesKept(sale, COST, 15, false));
  ok("and 15 % gives 2,205.00 again", r2(repriceByCost([{ qty: 20, unitPrice: 105.57, unitCost: 67.21 }], priceForEsagara(COST, 15)!)[0] * 20) === 2205);
  // As a draft its document is split with today's rule (the Eságara it leaves, on every row).
  const sv = applySplit([{ qty: 20, unit: 105.57, total: sale }], splitOf(sheet))!;
  ok("its draft document: 90.36 × 20 + 185.90 + 90.13 + 28.17 = 2,111.40", sv.lines[0].unit === 90.36 && JSON.stringify(sv.extras.map((x) => x.amount)) === "[185.9,90.13,28.17]" && sv.total === sale, sv);
}

// ---- several products in another currency, bank wire and a credit: every product earns the same Eságara ----
{
  const fx = 0.2512;
  const lines = [{ qty: 3, unitCost: 1200 }, { qty: 10, unitCost: 45.5 }, { qty: 1, unitCost: 9800 }];
  const supUsd = r2(lines.reduce((a, l) => a + l.qty * l.unitCost, 0) * fx); // 13,855 × 0.2512 = 3,480.38
  const other = 52 + 20 + 60 + 15 - 40;
  const cost = r2(supUsd + 310 + other);
  const price = priceForEsagara(cost, 22)!;
  const p = repriceByCost(lines.map((l) => ({ ...l, unitPrice: 0 })), price);
  const sale = sum(p.map((u, k) => r2(u * lines[k].qty)));
  ok("multi: the products add up to the price, to a few cents", Math.abs(sale - price) < 0.1, [sale, price]);
  ok("multi: the box reads 22", Math.abs(esagaraPctOf(sale, cost)! - 22) < 0.011, esagaraPctOf(sale, cost));
  ok("multi: each product has the same price ÷ cost", p.every((u, k) => Math.abs(u / lines[k].unitCost - p[0] / lines[0].unitCost) < 0.0005), p.map((u, k) => u / lines[k].unitCost));
  const snap = splitOf({ supplierUsd: supUsd, freightCost: 310, taxCost: 0, customsCost: 52, packingCost: 20, otherCosts: other })!;
  const doc = p.map((u, k) => ({ qty: lines[k].qty, unit: u, total: r2(u * lines[k].qty) }));
  const sv = applySplit(doc, snap)!;
  ok("multi: rows are shipping, customs and packing only", JSON.stringify(sv.extras.map((x) => x.k)) === '["freight","customs","packing"]', sv.extras);
  ok("multi: each row is its cost ÷ 0.78", Math.abs(sv.extras[0].amount - 310 / 0.78) < 0.6 && Math.abs(sv.extras[1].amount - 52 / 0.78) < 0.1 && Math.abs(sv.extras[2].amount - 20 / 0.78) < 0.1, sv.extras);
  ok("multi: the document adds up", sv.total === sale && sum([sv.products, ...sv.extras.map((x) => x.amount)]) === sale, [sv.total, sale]);
  ok("multi: unit × quantity = row", sv.lines.every((l, k) => Math.abs(l.unit * lines[k].qty - l.total) < 0.001));
  // the commercial invoice for a part of the order follows the quote
  const inv = docSplit([{ qty: 1, unitPrice: p[0] }], readSnap(JSON.parse(JSON.stringify(snap))), "ES")!;
  ok("invoice (part): same unit price as the quote", inv.lines[0].unit === sv.lines[0].unit, inv);
  ok("invoice (part): adds up", sum([inv.lines[0].total, ...inv.extras.map((x) => x.amount)]) === p[0], inv);
  ok("invoice (part): names in Spanish", inv.extras[0].label === "Envío hasta destino", inv.extras);
}

// ---- when the document is not split ----
ok("nothing but the product: no split", splitOf({ supplierUsd: 140, freightCost: 0, otherCosts: 0 }) === null);
ok("only bank wire and other: no split (they are never named)", splitOf({ supplierUsd: 140, freightCost: 0, otherCosts: 95 }) === null);
ok("no cost at all: no split", splitOf({ supplierUsd: 0, freightCost: 0, otherCosts: 0 }) === null);
ok("a credit that covers the product: no split", splitOf({ supplierUsd: 100, freightCost: 50, otherCosts: -100 }) === null);
ok("quoteSnap: a draft that asks for one price has no split", quoteSnap({ status: "DRAFT", priceSplit: false, splitSnap: null, supplierCost: SUP, freightCost: FREIGHT, taxCost: 80, customsCost: 0, packingCost: 25, otherCosts: OTHER }) === null);
ok("quoteSnap: a draft is split with today's sheet, version 1", quoteSnap({ status: "DRAFT", priceSplit: true, splitSnap: null, supplierCost: SUP, freightCost: FREIGHT, taxCost: 80, customsCost: 0, packingCost: 25, otherCosts: OTHER })?.v === 1);
ok("quoteSnap: the supplier's currency goes through its rate", JSON.stringify(quoteSnap({ status: "DRAFT", priceSplit: true, splitSnap: null, supplierCost: 5351.11, fxRate: 0.2512, freightCost: FREIGHT, taxCost: 80, customsCost: 0, packingCost: 25, otherCosts: OTHER })) === JSON.stringify(splitOf({ ...sheet, supplierUsd: r2(5351.11 * 0.2512) })));
ok("quoteSnap: presented before the split existed, none", quoteSnap({ status: "PRESENTED", priceSplit: true, splitSnap: null, supplierCost: SUP, freightCost: FREIGHT, taxCost: 80, customsCost: 0, packingCost: 25, otherCosts: OTHER }) === null);

// ---- a quote in pesos ----
{
  const trm = 3406.91, unit = Math.round(110.25 * trm);
  const sv = applySplit([{ qty: 20, unit, total: unit * 20 }], splitOf(sheet), "COP")!;
  ok("COP: whole pesos, adds up", Number.isInteger(sv.lines[0].unit) && sv.extras.every((x) => Number.isInteger(x.amount)) && sv.products + sv.extras.reduce((a, x) => a + x.amount, 0) === unit * 20, sv);
  ok("COP: the piece alone ≈ 94.37 × TRM", Math.abs(sv.lines[0].unit - 94.37 * trm) < 12, sv.lines[0].unit);
}

// ---- the customer's PO of a split quote ----
{
  const sv = applySplit([{ qty: 20, unit: 110.25, total: 2205 }], splitOf(sheet))!;
  const quoted = [{ allIn: 110.25, alone: sv.lines[0].unit }];
  const ex = sum(sv.extras.map((x) => x.amount));
  ok("PO that repeats the quote → the quoted price", poAllIn(quoted, [{ qty: 20, unit: 94.37 }], ex, ex)[0] === 110.25);
  ok("PO with the piece 1.00 cheaper → 109.25", poAllIn(quoted, [{ qty: 20, unit: 93.37 }], ex, ex)[0] === 109.25);
  ok("PO with 20.00 less of shipping → 109.25", poAllIn(quoted, [{ qty: 20, unit: 94.37 }], ex, ex - 20)[0] === 109.25);
}

// ---- «Investigar el precio de mercado»: the Eságara that puts a piece at a price ----
{
  const sc = { supplierUsd: SUP, freight: 165, tax: 80, customs: 0, packing: 25, wire: 0, misc: 260, credit: 0 };
  ok("market: the sheet's total cost", sheetTotal(sc) === COST);
  ok("market: with the split the product rows carry 1,604.20 (the product and «Otros»)", productCarry(sc, true) === 1604.2 && productCarry(sc, false) === COST, [productCarry(sc, true), productCarry(sc, false)]);
  // The tool works from the costs, before the all-in price goes to the cent: 94.36 here, 94.37 on the document.
  ok("market: at 15 % the piece alone is 94.36 (the document, from 110.25, prints 94.37)", unitAtEsagara(67.21, sc, 15, true) === 94.36, unitAtEsagara(67.21, sc, 15, true));
  ok("market: at 15 % the all-in price is 110.25", unitAtEsagara(67.21, sc, 15, false) === 110.25, unitAtEsagara(67.21, sc, 15, false));
  const e = esagaraForUnit(67.21, sc, 92, true)!;
  ok("market: 92 for the piece alone → 12.81 %", Math.abs(e - 12.814) < 0.01, e);
  ok("market: mirror", unitAtEsagara(67.21, sc, e, true) === 92, unitAtEsagara(67.21, sc, e, true));
  ok("market: and the whole sheet at that Eságara leaves it on every cost", Math.abs(esagaraPctOf(priceForEsagara(COST, e)!, COST)! - e) < 0.01);
  ok("market: a price under the cost gives a negative Eságara", esagaraForUnit(67.21, sc, 60, true)! < 0);
  ok("market: nothing to work with → null", esagaraForUnit(0, sc, 92, true) === null && esagaraForUnit(67.21, { ...sc, supplierUsd: 0 }, 92, true) === null && unitAtEsagara(67.21, sc, 100, true) === null);
}

// ---- «Precio de venta» typed: taken as typed, the Eságara follows it ----
ok("typed total 2,205 → 110.25 per unit", repriceByCost([{ qty: 20, unitPrice: 0, unitCost: 67.21 }], 2205)[0] === 110.25);
ok("typed price is read only when that box decides", typedPrice("price", "2205") === 2205 && typedPrice("pct", "2205") === null && typedPrice("price", "") === null);
ok("a typed price equal to today's moves nothing", !typedPriceMoves(2205, 2205, false) && typedPriceMoves(2205, 2300, false) && typedPriceMoves(2205, 2205, true));
ok("the Eságara a typed 2,000 leaves: 6.29 % over all the costs", esagaraPctOf(2000, COST) === 6.29, esagaraPctOf(2000, COST));

// ---- kept from C-41: a quote presented while it was live prints as it was presented (snapshot version 2) ----
{
  // The real case at 15 % as C-41 froze it: the product with the Eságara, every other row at cost, «Otros» named.
  const stored = { v: 2, product: 0.7489817183, parts: [{ k: "freight", share: 0.0781472009 }, { k: "tax", share: 0.037889552 }, { k: "packing", share: 0.011840485 }, { k: "misc", share: 0.1231410439 }], alone: [[105.57, 79.07]] };
  const snap = readSnap(JSON.parse(JSON.stringify(stored))) as SplitSnap;
  ok("v2: read back whole", snap.v === 2 && JSON.stringify(snap) === JSON.stringify(stored), snap);
  const sv = applySplit([{ qty: 20, unit: 105.57, total: 2111.4 }], snap)!;
  ok("v2: 79.07 × 20 = 1,581.40", sv.lines[0].unit === 79.07 && sv.products === 1581.4, sv.lines);
  ok("v2: rows at cost 165 / 80 / 25 / 260", JSON.stringify(sv.extras) === JSON.stringify([{ k: "freight", amount: 165 }, { k: "tax", amount: 80 }, { k: "packing", amount: 25 }, { k: "misc", amount: 260 }]), sv.extras);
  ok("v2: total 2,111.40", sv.total === 2111.4);
  ok("v2: its rows keep their names", splitLabel("misc", "ES") === "Otros cargos" && splitLabel("misc", "EN") === "Other charges" && splitLabel("wire", "ES") === "Gastos bancarios" && splitLabel("wire", "EN") === "Bank charges");
  ok("v2: quoteSnap gives a presented quote its frozen snapshot", JSON.stringify(quoteSnap({ status: "PRESENTED", priceSplit: true, splitSnap: stored, supplierCost: SUP, freightCost: FREIGHT, taxCost: 80, customsCost: 0, packingCost: 25, otherCosts: OTHER })) === JSON.stringify(stored));
  const inv = docSplit([{ qty: 20, unitPrice: 105.57 }], snap, "ES")!;
  ok("v2: the invoice follows it", inv.lines[0].unit === 79.07 && JSON.stringify(inv.extras.map((x) => [x.label, x.amount])) === JSON.stringify([["Envío hasta destino", 165], ["Arancel e impuestos de importación", 80], ["Empaque", 25], ["Otros cargos", 260]]), inv);
  ok("v2: the PO that repeats it gives the quoted price", poAllIn([{ allIn: 105.57, alone: 79.07 }], [{ qty: 20, unit: 79.07 }], 530, 530)[0] === 105.57);
  // The same quote in pesos (the pairs are dollars: the piece goes by its share, the rows by theirs of the peso total),
  // with a snapshot that has no pairs (a product that had no cost of its own) and on the invoice for half the order.
  const cop = applySplit([{ qty: 20, unit: 359667, total: 7193340 }], snap, "COP")!;
  ok("v2 in pesos: 269,384 × 20 + 562,139 + 272,552 + 85,173 + 885,796 = 7,193,340", cop.lines[0].unit === 269384 && cop.products === 5387680 && JSON.stringify(cop.extras.map((x) => x.amount)) === "[562139,272552,85173,885796]" && cop.total === 7193340, cop);
  const { alone: _pairs, ...noPairs } = stored;
  const np = applySplit([{ qty: 20, unit: 105.57, total: 2111.4 }], readSnap(noPairs))!;
  ok("v2 without pairs: still 79.07 and 165 / 80 / 25 / 260", np.lines[0].unit === 79.07 && JSON.stringify(np.extras.map((x) => x.amount)) === "[165,80,25,260]" && np.total === 2111.4, np);
  const half = docSplit([{ qty: 10, unitPrice: 105.57 }], snap, "EN")!;
  ok("v2: the invoice for half the order: 79.07 × 10 and half of every row", half.lines[0].unit === 79.07 && half.lines[0].total === 790.7 && JSON.stringify(half.extras.map((x) => [x.label, x.amount])) === JSON.stringify([["Shipping to destination", 82.5], ["Import duties and taxes", 40], ["Packing", 12.5], ["Other charges", 130]]), half);
  // Three products, a bank wire and a credit, as C-41 froze them.
  const multi = { v: 2, product: 0.9145294415, parts: [{ k: "freight", share: 0.0635377404 }, { k: "customs", share: 0.0106579435 }, { k: "packing", share: 0.0040992091 }, { k: "wire", share: 0.0122976272 }, { k: "misc", share: 0.0030744068 }], alone: [[422.58, 386.46], [16.02, 14.65], [3451.05, 3156.1]] };
  const m = applySplit([{ qty: 3, unit: 422.58, total: 1267.74 }, { qty: 10, unit: 16.02, total: 160.2 }, { qty: 1, unit: 3451.05, total: 3451.05 }], readSnap(multi))!;
  ok("v2 (three products): 386.46 / 14.65 / 3,156.10", JSON.stringify(m.lines.map((l) => l.unit)) === "[386.46,14.65,3156.1]" && m.products === 4461.98, m.lines);
  ok("v2 (three products): 270.01 / 52 / 20 / 60 / 15 = 4,878.99", JSON.stringify(m.extras.map((x) => [x.k, x.amount])) === '[["freight",270.01],["customs",52],["packing",20],["wire",60],["misc",15]]' && m.total === 4878.99, m);
  const mu = [422.58, 16.02, 3451.05].map((x) => Math.round(x * 3406.91));
  const mc = applySplit([{ qty: 3, unit: mu[0], total: mu[0] * 3 }, { qty: 10, unit: mu[1], total: mu[1] * 10 }, { qty: 1, unit: mu[2], total: mu[2] }], readSnap(multi), "COP")!;
  ok("v2 (three products) in pesos", JSON.stringify(mc.lines.map((l) => l.unit)) === "[1316641,49914,10752504]" && JSON.stringify(mc.extras.map((x) => [x.k, x.amount])) === '[["freight",919900],["customs",177159],["packing",68138],["wire",204415],["misc",51104]]' && mc.total === 16622283, mc);
  // A snapshot nobody can trust is not printed.
  ok("a broken snapshot is not read", readSnap(null) === null && readSnap({ v: 2, product: 1.2, parts: [] }) === null && readSnap({ v: 2, product: 0.5, parts: [{ k: "nope", share: 0.5 }] }) === null);
  ok("version 1 never carries pairs", readSnap({ v: 1, product: 0.85593853, parts: [{ k: "freight", share: 0.08803756 }], alone: [[1, 2]] })?.alone === undefined);
}
// ---- version 1 snapshots (the rule): the quote presented in the morning of 2026-12-29 ----
{
  const v1 = readSnap({ v: 1, product: 0.85593854, parts: [{ k: "freight", share: 0.08803756 }, { k: "tax", share: 0.04268488 }, { k: "packing", share: 0.01333902 }] })!;
  const sv = applySplit([{ qty: 20, unit: 110.25, total: 2205 }], v1)!;
  ok("v1: 94.37 / 194.09 / 94.10 / 29.41", sv.lines[0].unit === 94.37 && JSON.stringify(sv.extras.map((x) => x.amount)) === "[194.09,94.1,29.41]", sv);
  ok("v1: a snapshot stored without its version is version 1", readSnap({ product: 0.85593853, parts: [{ k: "freight", share: 0.08803756 }] })?.v === 1);
  ok("v1: the two rows of C-41 are read only from version 2", readSnap({ product: 0.8, parts: [{ k: "misc", share: 0.2 }] }) === null && JSON.stringify(readSnap({ v: 1, product: 0.8, parts: [{ k: "freight", share: 0.15 }, { k: "wire", share: 0.05 }] })) === JSON.stringify({ v: 1, product: 0.8, parts: [{ k: "freight", share: 0.15 }] }));
  ok("today's sheet makes that same snapshot", JSON.stringify(splitOf(sheet)) === JSON.stringify(v1), splitOf(sheet));
}
console.log(bad ? `\n${bad} FAILED of ${n}` : `\nall ${n} passed`);
process.exit(bad ? 1 : 0);
