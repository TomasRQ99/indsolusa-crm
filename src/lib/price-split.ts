import { lineAmount, money2, mulMoney, subMoney, sumMoney, type MoneyIn } from "./money";
import { allCosted, costDetail, passPerUnit } from "./cost-lines";

// The price split of a customer document (owner, 2026-12-29): "the PDF should show the split of the costs,
// shipping, packaging, taxes". The product and every other cost of the sheet are printed as separate rows, each
// with its amount.
//
// How the amounts come out (the owner's correction of that same day, after seeing the first version): «El Eságara
// SOLO se aplica sobre el precio unitario, que al multiplicarlo nos da el precio total. No debe ser aplicado a nada
// más.» So each product's row is the product alone, with the Eságara (unit cost ÷ (1 − Eságara %), times the
// quantity), and every other row of the sheet is printed at what it costs us: shipping, duties and taxes, customs
// paperwork, packing, bank charges (the wire) and other charges. The credit in our favor has no row: it is taken
// off the biggest of those rows.
//
// Nothing stored changes: the prices of the lines stay all-in (the product plus its part of those costs, to the
// cent), as every other screen of SOLU reads them. The split is how a document shows those same prices: each
// product's all-in price less its part of the costs that pass at cost (cost-lines.ts: passPerUnit). That part is
// rounded to the cent per unit, so the rows at cost can be a few cents off the sheet in total: the biggest row
// takes them, and the document's total never changes.
//
// The first version, live for a few hours on 2026-12-29, spread the Eságara over every row (each row its share of
// the price). A quote presented in those hours keeps the document the customer received: its frozen snapshot is
// version 1 and is still printed the old way.
//
// Pure: safe on the server and in the browser.

export const SPLIT_PARTS = [
  { k: "freight", es: "Envío hasta destino", en: "Shipping to destination", shortEs: "Envío", shortEn: "Shipping" },
  { k: "tax", es: "Arancel e impuestos de importación", en: "Import duties and taxes", shortEs: "Arancel e impuestos", shortEn: "Duties and taxes" },
  { k: "customs", es: "Trámite de aduana", en: "Customs clearance", shortEs: "Aduana", shortEn: "Customs" },
  { k: "packing", es: "Empaque", en: "Packing", shortEs: "Empaque", shortEn: "Packing" },
  { k: "wire", es: "Gastos bancarios", en: "Bank charges", shortEs: "Banco", shortEn: "Bank" },
  { k: "misc", es: "Otros cargos", en: "Other charges", shortEs: "Otros", shortEn: "Other" },
] as const;
export type SplitKey = (typeof SPLIT_PARTS)[number]["k"];
const KEYS = SPLIT_PARTS.map((p) => p.k) as readonly string[];

/** What a document needs to print the split. Frozen on the quote when it is presented.
 *  v 1: the Eságara spread over every row (2026-12-29, first hours): `product` + every `share` = 1, shares of the cost.
 *  v 2: the Eságara on the product only: each `share` is that row's cost ÷ the sale, `product` is what the product
 *  rows add up to ÷ the sale, and `alone` pairs each product's all-in unit price with its price alone (USD). */
export type SplitSnap = { v: 1 | 2; product: number; parts: { k: SplitKey; share: number }[]; alone?: [number, number][] };

/** The costs of a sheet, in USD, as the quote stores them. */
export type SplitCosts = {
  freightCost?: MoneyIn; taxCost?: MoneyIn; customsCost?: MoneyIn; packingCost?: MoneyIn; wireCost?: MoneyIn; creditAmount?: MoneyIn;
  /** The quote's "other costs" total (taxes + customs + packing + wire + other − credit), as stored. */
  otherCosts: MoneyIn;
};
/** A product of the sheet: its all-in price per unit (USD) and what the supplier charges per unit (any currency). */
export type SplitLineIn = { qty: number; unitPrice: MoneyIn; unitCost: MoneyIn | null };

const share10 = (n: number) => Math.round(n * 1e10) / 1e10;

/** The split of a cost sheet at today's prices (version 2). Null when there is nothing to split (no price, none of
 *  the other costs has an amount) or when the product cannot be told apart (a credit that covers those costs, a
 *  product that would be left with nothing). */
export function splitOf(c: SplitCosts, lines: SplitLineIn[]): SplitSnap | null {
  const d = costDetail(c);
  const at: Record<SplitKey, number> = { freight: money2(c.freightCost), tax: d.tax, customs: d.customs, packing: d.packing, wire: d.wire, misc: d.misc };
  const sale = sumMoney(lines.map((l) => lineAmount(l.qty, l.unitPrice)));
  if (!(sale > 0)) return null;
  const shown = SPLIT_PARTS.filter((p) => at[p.k] > 0);
  if (!shown.length) return null;
  // What passes at cost, with the credit already off.
  const pass = sumMoney([c.freightCost, c.otherCosts]);
  let products: number;
  let alone: [number, number][] | undefined;
  if (allCosted(lines)) {
    const per = passPerUnit(lines, pass);
    const units = lines.map((l, n) => subMoney(l.unitPrice, per[n]));
    if (units.some((u, n) => money2(lines[n].unitPrice) > 0 && !(u > 0))) return null;
    alone = lines.map((l, n) => [money2(l.unitPrice), units[n]]);
    products = sumMoney(lines.map((l, n) => lineAmount(l.qty, units[n])));
  } else {
    // A product without its own cost: the costs at cost cannot be given to each product, so they come off in
    // proportion to the prices.
    products = subMoney(sale, pass);
  }
  const product = share10(products / sale);
  if (!(product > 0.0001 && product < 1)) return null;
  return { v: 2, product, parts: shown.map((p) => ({ k: p.k, share: share10(at[p.k] / sale) })), ...(alone ? { alone } : {}) };
}

/** A stored snapshot, checked before it is trusted (it comes back from a JSON column). */
export function readSnap(v: unknown): SplitSnap | null {
  if (!v || typeof v !== "object") return null;
  const o = v as { v?: unknown; product?: unknown; parts?: unknown; alone?: unknown };
  const ver = o.v === 2 ? 2 : 1;
  const product = typeof o.product === "number" && o.product > 0 && o.product < 1 ? o.product : null;
  const parts = Array.isArray(o.parts)
    ? o.parts.flatMap((p) => (p && typeof p === "object" && KEYS.includes((p as { k: string }).k) && typeof (p as { share: unknown }).share === "number" && (p as { share: number }).share > 0 ? [{ k: (p as { k: SplitKey }).k, share: (p as { share: number }).share }] : []))
    : [];
  const alone = ver === 2 && Array.isArray(o.alone)
    ? o.alone.flatMap((p) => (Array.isArray(p) && p.length === 2 && typeof p[0] === "number" && typeof p[1] === "number" && p[0] > 0 && p[1] > 0 ? [[p[0], p[1]] as [number, number]] : []))
    : [];
  return product != null && parts.length ? { v: ver, product, parts, ...(alone.length ? { alone } : {}) } : null;
}

export type SplitLine = { qty: number; unit: number; total: number };
export type SplitView = {
  /** The product rows: price per unit and total of the product alone. */
  lines: { unit: number; total: number }[];
  /** The other rows, in the order they are printed. */
  extras: { k: SplitKey; amount: number }[];
  /** What the product rows add up to. */
  products: number;
  /** Everything: the same total the document had before the split, to the cent. */
  total: number;
};

/** The same lines, shown split. `lines` are the all-in prices of the document, in its own currency (USD to the
 *  cent, COP in whole pesos). The total never changes: the product's unit prices come first and the other rows take
 *  what is left, the biggest of them taking the last cents (and, in version 2, the credit in our favor). Null when
 *  it cannot be split cleanly (then the document is printed as before, with one all-in price). */
export function applySplit(lines: SplitLine[], snap: SplitSnap | null, currency: "USD" | "COP" = "USD"): SplitView | null {
  if (!snap || !lines.length) return null;
  const cop = currency === "COP";
  const v2 = snap.v === 2;
  const r = (v: number) => (cop ? Math.round(v) : money2(v.toFixed(6)));
  const total = cop ? lines.reduce((a, l) => a + l.total, 0) : sumMoney(lines.map((l) => l.total));
  if (!(total > 0)) return null;
  // Version 2 knows each product's price alone, to the cent, for the prices the sheet had (USD documents).
  const pairs = v2 && !cop ? snap.alone ?? [] : [];
  const known = (unit: number) => pairs.find((p) => Math.abs(p[0] - unit) < 0.005)?.[1] ?? null;
  const out = lines.map((l) => {
    const unit = known(l.unit) ?? r(cop ? l.unit * snap.product : mulMoney(l.unit, snap.product));
    return { unit, total: cop ? unit * l.qty : lineAmount(l.qty, unit) };
  });
  if (out.some((l, n) => lines[n].unit > 0 && !(l.unit > 0))) return null;
  const products = cop ? out.reduce((a, l) => a + l.total, 0) : sumMoney(out.map((l) => l.total));
  const rest = r(total - products);
  if (!(rest > 0)) return null;
  const weight = snap.parts.reduce((a, p) => a + p.share, 0);
  const big = snap.parts.reduce((a, p) => (p.share > a.share ? p : a), snap.parts[0]);
  const amounts = new Map<SplitKey, number>();
  let given = 0;
  for (const p of snap.parts) {
    if (p === big) continue;
    // Version 2: the row is what it costs (its share of this document's total). Version 1: its share of what is left.
    const a = v2 ? r(total * p.share) : r((rest * p.share) / weight);
    amounts.set(p.k, a);
    given = r(given + a);
  }
  amounts.set(big.k, r(rest - given));
  if ([...amounts.values()].some((a) => a < 0)) return null;
  const extras = SPLIT_PARTS.flatMap((p) => { const a = amounts.get(p.k); return a != null && a > 0 ? [{ k: p.k, amount: a }] : []; });
  return extras.length ? { lines: out, extras, products, total } : null;
}

export const splitLabel = (k: SplitKey, lang: "ES" | "EN", short = false) => {
  const p = SPLIT_PARTS.find((x) => x.k === k)!;
  return lang === "EN" ? (short ? p.shortEn : p.en) : short ? p.shortEs : p.es;
};

/** A USD document's lines, split and labelled for printing (the commercial invoice follows the quote the customer
 *  accepted: owner, 2026-12-29). Null = print the lines as they are. */
export function docSplit(lines: { qty: number; unitPrice: number }[], snap: SplitSnap | null, lang: "ES" | "EN"): { lines: { unit: number; total: number }[]; extras: { label: string; amount: number }[] } | null {
  const sv = applySplit(lines.map((l) => ({ qty: l.qty, unit: money2(l.unitPrice), total: lineAmount(l.qty, l.unitPrice) })), snap, "USD");
  return sv ? { lines: sv.lines, extras: sv.extras.map((x) => ({ label: splitLabel(x.k, lang), amount: x.amount })) } : null;
}

/** The split a quote prints. A draft shows what its sheet says today (when the quote asks for the split); once
 *  presented it shows what was frozen that day, and a quote presented before the split existed has none. */
export function quoteSnap(q: SplitCosts & { status: string; priceSplit: boolean; splitSnap: unknown; lines: SplitLineIn[] }): SplitSnap | null {
  if (q.status !== "DRAFT") return readSnap(q.splitSnap);
  if (!q.priceSplit) return null;
  return splitOf(q, q.lines);
}

// ---------- the customer's PO of a split quote ----------
// The PO is typed as it comes: the price of each product alone and the amount of each other row. SOLU keeps prices
// all-in, so each line takes back its part of the other rows: what was quoted, plus what the PO changed. A change in
// a product's price passes as it is; a change in the other rows is spread by the value of the products. A PO that
// repeats the quote gives back exactly the quoted prices.

export function poAllIn(quoted: { allIn: number; alone: number }[], typed: { qty: number; unit: number }[], extrasQuoted: number, extrasTyped: number, currency: "USD" | "COP" = "USD"): number[] {
  const r = (v: number) => (currency === "COP" ? Math.round(v) : money2(v.toFixed(6)));
  const more = extrasTyped - extrasQuoted;
  const goods = typed.reduce((a, l) => a + Math.max(0, l.qty) * l.unit, 0);
  return typed.map((l, n) => {
    const q = quoted[n];
    if (!q) return r(l.unit);
    const spread = Math.abs(more) > 0.004 && goods > 0 && l.qty > 0 ? (more * ((l.qty * l.unit) / goods)) / l.qty : 0;
    return Math.max(0, r(q.allIn + (l.unit - q.alone) + spread));
  });
}

// ---------- the Eságara that puts a product at a price per unit ----------
// «Investigar el precio de mercado» offers to adjust the Eságara so a piece sells at the price the market suggests.
// The Eságara is earned on the product only, so a piece alone is its unit cost ÷ (1 − Eságara): one piece's price
// decides the Eságara of the whole sheet. When the document shows one all-in price instead of the split, that price
// also carries the piece's part of the costs that pass at cost.

export type SheetCosts = { supplierUsd: number; freight: number; tax: number; customs: number; packing: number; wire: number; misc: number; credit: number };

const c2 = (n: number) => Math.round(n * 100) / 100;
export const sheetTotal = (c: SheetCosts) => c2(c.supplierUsd + c.freight + c.tax + c.customs + c.packing + c.wire + c.misc - c.credit);

/** What passes to the customer at cost on this sheet (the credit already off). */
export const sheetPass = (c: SheetCosts) => c2(c.freight + c.tax + c.customs + c.packing + c.wire + c.misc - c.credit);

/** True when the document can print the other costs on rows of their own: one of them has an amount and the credit
 *  does not cover them. */
export const sheetSplits = (c: SheetCosts) => c.freight + c.tax + c.customs + c.packing + c.wire + c.misc > 0 && sheetPass(c) > 0;

/** The piece's part of the costs at cost, per unit, when the document shows one all-in price (0 with the split). */
const carried = (unitCostUsd: number, c: SheetCosts, split: boolean) => (split ? 0 : (sheetPass(c) * unitCostUsd) / c.supplierUsd);

/** Eságara % (not rounded) that leaves a piece at `target` per unit. Null when it cannot be worked out. It can be
 *  negative: the market price is under what the piece costs us. */
export function esagaraForUnit(unitCostUsd: number, c: SheetCosts, target: number, split: boolean): number | null {
  if (!(unitCostUsd > 0) || !(c.supplierUsd > 0) || !(target > 0)) return null;
  const alone = target - carried(unitCostUsd, c, split);
  if (!(alone > 0)) return null;
  return (1 - unitCostUsd / alone) * 100;
}

/** The price per unit a piece gets at an Eságara % (the mirror of esagaraForUnit). */
export function unitAtEsagara(unitCostUsd: number, c: SheetCosts, pct: number, split: boolean): number | null {
  if (!(unitCostUsd > 0) || !(c.supplierUsd > 0) || !Number.isFinite(pct) || pct >= 100) return null;
  return c2(unitCostUsd / (1 - pct / 100) + carried(unitCostUsd, c, split));
}
