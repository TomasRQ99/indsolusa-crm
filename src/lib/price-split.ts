import { lineAmount, money2, mulMoney, sumMoney, type MoneyIn } from "./money";

// The price split of a customer document (owner, 2026-12-29): "the PDF should show the split of the costs,
// shipping, packaging, taxes". The product, the shipping, the duties and taxes, the customs paperwork and the
// packing are printed as separate rows, each with its amount.
//
// How the amounts come out (the owner's choice that day): the Eságara is spread over every row. Each row is its cost
// ÷ (1 − Eságara %), which is the same as giving each row the share of the price that its cost is of the total
// cost. So the customer never sees what anything costs us, and the product's price per unit is the product alone,
// comparable with what the market asks before freight and duties.
//
// Nothing stored changes: the prices of the lines stay all-in (product with everything), as every other screen of
// SOLU reads them. The split is how a document shows those same prices. Bank wire, "other" and the credit in our
// favor are not named to the customer: they stay inside the product's rows.
//
// While C-41 was live (from 14:33 of that same day until C-42 was published on 2026-12-30) the Eságara went on the
// product only and every other cost was printed at cost, with two more rows (bank charges, other charges). The owner
// withdrew it on the evening of the 29th (C-42: "i made a mistake... the esagra is applied to all our costs such as
// shipping and the cost of the item"). A quote presented while C-41 was live keeps the document the customer
// received: its frozen snapshot is version 2 and is still printed that way (readSnap and applySplit below). Nothing
// new is made in version 2, and its two extra rows are read only from a version 2 snapshot.
//
// Pure: safe on the server and in the browser.

export const SPLIT_PARTS = [
  { k: "freight", es: "Envío hasta destino", en: "Shipping to destination", shortEs: "Envío", shortEn: "Shipping" },
  { k: "tax", es: "Arancel e impuestos de importación", en: "Import duties and taxes", shortEs: "Arancel e impuestos", shortEn: "Duties and taxes" },
  { k: "customs", es: "Trámite de aduana", en: "Customs clearance", shortEs: "Aduana", shortEn: "Customs" },
  { k: "packing", es: "Empaque", en: "Packing", shortEs: "Empaque", shortEn: "Packing" },
  // Only inside a version 2 snapshot (see above): a sheet never names these two to the customer.
  { k: "wire", es: "Gastos bancarios", en: "Bank charges", shortEs: "Banco", shortEn: "Bank" },
  { k: "misc", es: "Otros cargos", en: "Other charges", shortEs: "Otros", shortEn: "Other" },
] as const;
export type SplitKey = (typeof SPLIT_PARTS)[number]["k"];
const KEYS = SPLIT_PARTS.map((p) => p.k) as readonly string[];
/** The rows a sheet names to the customer, in the order they are printed. */
const NAMED = ["freight", "tax", "customs", "packing"] as const;

/** What a document needs to print the split. Frozen on the quote when it is presented.
 *  v 1 (the rule): the share of the price each row carries; `product` + every `share` = 1.
 *  v 2 (only quotes presented while the Eságara went on the product only, C-41: from 2026-12-29 14:33 until C-42 was
 *  published on 2026-12-30): each `share` is that row's cost ÷ the sale, `product` is what the product rows add up
 *  to ÷ the sale, and `alone` pairs each product's all-in unit price with its price alone (USD). */
export type SplitSnap = { v: 1 | 2; product: number; parts: { k: SplitKey; share: number }[]; alone?: [number, number][] };

export type SplitCosts = {
  /** What the supplier charges for the products, in USD. */
  supplierUsd: MoneyIn;
  freightCost?: MoneyIn; taxCost?: MoneyIn; customsCost?: MoneyIn; packingCost?: MoneyIn;
  /** The quote's "other costs" total (taxes + customs + packing + wire + other − credit), as stored. */
  otherCosts: MoneyIn;
};

const share8 = (n: number) => Math.round(n * 1e8) / 1e8;

/** The shares of a cost sheet. Null when there is nothing to split (no cost, none of the named costs has an amount)
 *  or when the product would be left with nothing (a credit bigger than the product). */
export function splitOf(c: SplitCosts): SplitSnap | null {
  const named: Record<(typeof NAMED)[number], number> = { freight: money2(c.freightCost), tax: money2(c.taxCost), customs: money2(c.customsCost), packing: money2(c.packingCost) };
  const total = sumMoney([c.supplierUsd, c.freightCost, c.otherCosts]);
  if (!(total > 0)) return null;
  const parts = NAMED.filter((k) => named[k] > 0).map((k) => ({ k, share: share8(named[k] / total) }));
  if (!parts.length) return null;
  const product = share8(1 - parts.reduce((a, p) => a + p.share, 0));
  return product > 0.0001 ? { v: 1, product, parts } : null;
}

/** A stored snapshot, checked before it is trusted (it comes back from a JSON column). */
export function readSnap(v: unknown): SplitSnap | null {
  if (!v || typeof v !== "object") return null;
  const o = v as { v?: unknown; product?: unknown; parts?: unknown; alone?: unknown };
  const ver = o.v === 2 ? 2 : 1;
  // The two rows of C-41 (bank charges, other charges) exist only in version 2: version 1 reads the four it names.
  const keys: readonly string[] = ver === 2 ? KEYS : NAMED;
  const product = typeof o.product === "number" && o.product > 0 && o.product < 1 ? o.product : null;
  const parts = Array.isArray(o.parts)
    ? o.parts.flatMap((p) => (p && typeof p === "object" && keys.includes((p as { k: string }).k) && typeof (p as { share: unknown }).share === "number" && (p as { share: number }).share > 0 ? [{ k: (p as { k: SplitKey }).k, share: (p as { share: number }).share }] : []))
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
 *  cent, COP in whole pesos). The total never changes: the product's unit prices are rounded first and the other
 *  rows take what is left, the biggest of them taking the last cents. Null when it cannot be split cleanly (then the
 *  document is printed as before, with one all-in price). A version 2 snapshot prints as it was presented: each
 *  product at its price alone and the other rows at what they cost. */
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
    // Version 1: the row's share of what is left. Version 2: what the row costs (its share of this document's total).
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
export function quoteSnap(q: { status: string; priceSplit: boolean; splitSnap: unknown; supplierCost: MoneyIn; fxRate?: MoneyIn; freightCost: MoneyIn; taxCost: MoneyIn; customsCost: MoneyIn; packingCost: MoneyIn; otherCosts: MoneyIn }): SplitSnap | null {
  if (q.status !== "DRAFT") return readSnap(q.splitSnap);
  if (!q.priceSplit) return null;
  return splitOf({ supplierUsd: q.fxRate ? mulMoney(q.supplierCost, q.fxRate) : money2(q.supplierCost), freightCost: q.freightCost, taxCost: q.taxCost, customsCost: q.customsCost, packingCost: q.packingCost, otherCosts: q.otherCosts });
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
// On the sheet every product earns the same Eságara, so one piece's price per unit decides it for the whole sheet:
//   product unit price = its unit cost × (cost carried by the products ÷ what the supplier charges) ÷ (1 − Eságara)
// where "cost carried by the products" is the total cost minus the rows printed apart (with the split), or the
// whole cost (when the document shows one all-in price).

export type SheetCosts = { supplierUsd: number; freight: number; tax: number; customs: number; packing: number; wire: number; misc: number; credit: number };

export const sheetTotal = (c: SheetCosts) => Math.round((c.supplierUsd + c.freight + c.tax + c.customs + c.packing + c.wire + c.misc - c.credit) * 100) / 100;

/** The part of the total cost that the product rows carry. */
export function productCarry(c: SheetCosts, split: boolean): number {
  const total = sheetTotal(c);
  return split ? Math.round((total - c.freight - c.tax - c.customs - c.packing) * 100) / 100 : total;
}

/** Eságara % (not rounded) that leaves a piece at `target` per unit. Null when it cannot be worked out. It can be
 *  negative: the market price is under what the piece costs us. */
export function esagaraForUnit(unitCostUsd: number, c: SheetCosts, target: number, split: boolean): number | null {
  if (!(unitCostUsd > 0) || !(c.supplierUsd > 0) || !(target > 0)) return null;
  const carry = productCarry(c, split);
  if (!(carry > 0)) return null;
  return (1 - (unitCostUsd * (carry / c.supplierUsd)) / target) * 100;
}

/** The price per unit a piece gets at an Eságara % (the mirror of esagaraForUnit). */
export function unitAtEsagara(unitCostUsd: number, c: SheetCosts, pct: number, split: boolean): number | null {
  if (!(unitCostUsd > 0) || !(c.supplierUsd > 0) || !Number.isFinite(pct) || pct >= 100) return null;
  const carry = productCarry(c, split);
  if (!(carry > 0)) return null;
  return Math.round(((unitCostUsd * (carry / c.supplierUsd)) / (1 - pct / 100)) * 100) / 100;
}
