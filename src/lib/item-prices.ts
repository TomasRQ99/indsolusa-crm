// The price of each product of a Need. The Need's products are created early (often with no price: the new-request
// form only knows what the customer asked for); the price is decided later, on the quote, and committed with the
// customer's PO. Deliveries and invoices read the Need's products, so the price must come back to them, or an
// invoice comes out at USD 0,00 (found by the owner on 2026-11-18). Nobody types the price a second time.

import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { needQuote } from "./quote-options";

type Tx = Prisma.TransactionClient | typeof db;
type Line = { code: string | null; description: string; qty: number; unitPrice: unknown; unitCost?: unknown };
const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

/** Bring the prices of `lines` (a quote's or a customer PO's) to the Need's products.
 *  fill = only where the product has no price yet · set = the lines are the commitment, they win. */
export async function syncItemPrices(tx: Tx, dealId: string, lines: Line[], mode: "fill" | "set") {
  if (!lines.length) return 0;
  const items = await tx.dealItem.findMany({ where: { dealId }, orderBy: { id: "asc" } });
  if (items.length === 0) {
    // A Need that was quoted without products of its own: its products are what was quoted.
    await tx.dealItem.createMany({ data: lines.filter((l) => l.qty > 0).map((l) => ({ dealId, qty: l.qty, code: l.code, description: l.description, unitPrice: Number(l.unitPrice) || 0, ...(l.unitCost != null ? { unitCost: Number(l.unitCost) } : {}) })) });
    return lines.length;
  }
  const used = new Set<number>();
  const pick = (test: (l: Line) => boolean) => { const k = lines.findIndex((l, n) => !used.has(n) && test(l)); if (k >= 0) used.add(k); return k; };
  let changed = 0;
  for (let n = 0; n < items.length; n++) {
    const it = items[n];
    let k = it.code ? pick((l) => !!l.code && norm(l.code) === norm(it.code)) : -1;
    if (k < 0) k = pick((l) => norm(l.description) === norm(it.description));
    if (k < 0 && items.length === lines.length && !used.has(n)) { k = n; used.add(n); }
    if (k < 0) continue;
    // What the supplier charges for it comes along (quote lines carry it; a customer PO does not).
    const cost = lines[k].unitCost == null ? null : Number(lines[k].unitCost);
    if (cost != null && cost > 0 && Number(it.unitCost ?? -1) !== cost && (mode === "set" || it.unitCost == null)) await tx.dealItem.update({ where: { id: it.id }, data: { unitCost: cost } });
    const price = Number(lines[k].unitPrice) || 0;
    if (price <= 0 || Number(it.unitPrice) === price) continue;
    if (mode === "fill" && Number(it.unitPrice) > 0) continue;
    await tx.dealItem.update({ where: { id: it.id }, data: { unitPrice: price } });
    changed++;
  }
  // A product added on the quote (a second, a third…) that the Need does not have yet: the Need gets it, so the
  // delivery and the invoice have every product. Only as many as the document has more than the Need.
  let extra = lines.length - items.length;
  for (let k = 0; k < lines.length && extra > 0; k++) {
    if (used.has(k) || !(lines[k].qty > 0)) continue;
    const l = lines[k];
    await tx.dealItem.create({ data: { dealId, qty: l.qty, code: l.code, description: l.description, unitPrice: Number(l.unitPrice) || 0, ...(l.unitCost != null ? { unitCost: Number(l.unitCost) } : {}) } });
    extra--; changed++;
  }
  return changed;
}

/** For Needs that already went through: products still at price 0 take the price of the accepted PO, or of the
 *  quote that was presented. Called before billing reads them. Does nothing when every product has its price. */
export async function repairItemPrices(dealId: string) {
  const zero = await db.dealItem.count({ where: { dealId, unitPrice: { lte: 0 } } });
  const none = zero === 0 ? await db.dealItem.count({ where: { dealId } }) : 1;
  if (zero === 0 && none > 0) return 0;
  const po = await db.customerPO.findFirst({ where: { dealId, rejectedAt: null, acceptance: { isNot: null } }, orderBy: { receivedAt: "desc" }, select: { lines: { orderBy: { position: "asc" }, select: { code: true, description: true, qty: true, unitPrice: true } } } });
  if (po?.lines.length) return syncItemPrices(db, dealId, po.lines, "fill");
  const q = needQuote(await db.quote.findMany({ where: { dealId, status: { in: ["ACCEPTED", "PRESENTED"] } }, select: { number: true, rev: true, status: true, createdAt: true, presentedAt: true, supplyPrimary: true, lines: { orderBy: { position: "asc" }, select: { code: true, description: true, qty: true, unitPrice: true } } } }));
  return q?.lines.length ? syncItemPrices(db, dealId, q.lines, "fill") : 0;
}
