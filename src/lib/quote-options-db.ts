// Database side of «several quotes of one Need, each from its own source» (rules: quote-options.ts).
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { BASE_CURRENCY } from "./currencies";
import { syncItemPrices } from "./item-prices";
import { money2, mulMoney } from "./money";
import { matchSupplier } from "./purchasing";
import { saleOf, validUntil } from "./quote";
import { supplierOfLead } from "./lead-supplier";
import { followsNeed, liveOptions, sourceKey } from "./quote-options";

export const optionSelect = { id: true, number: true, rev: true, status: true, createdAt: true, presentedAt: true, supplyPrimary: true } satisfies Prisma.QuoteSelect;

/** The Need takes the value, the costs and the source of another of its quotes: the customer accepted that option,
 *  or the one the Need followed was ruled out. `why` opens the line added on top of «Fuente». */
export async function moveNeedTo(tx: Prisma.TransactionClient, dealId: string, quoteId: string, why: string) {
  const q = await tx.quote.findUniqueOrThrow({ where: { id: quoteId }, include: { lines: { orderBy: { position: "asc" } } } });
  const d = await tx.deal.findUniqueOrThrow({ where: { id: dealId }, select: { sourcingNote: true, promiseText: true } });
  const supplier = q.supplyPrimary ? matchSupplier(q.supplyPrimary, await tx.supplier.findMany({ select: { id: true, name: true } })) : null;
  const foreign = q.costCurrency !== BASE_CURRENCY && q.fxRate != null;
  const sale = q.protSale != null ? money2(q.protSale) : saleOf(q.lines);
  const line = q.supplyPrimary ? `${why} (cotización Nº ${q.number}): ${q.supplyPrimary}` : null;
  // What the other source charged for each product does not stay on the Need: it takes this quote's, or none.
  await tx.dealItem.updateMany({ where: { dealId }, data: { unitCost: null } });
  await syncItemPrices(tx, dealId, q.lines, "set");
  await tx.deal.update({
    where: { id: dealId },
    data: {
      amount: sale,
      supplierCost: foreign ? mulMoney(q.supplierCost, q.fxRate!) : money2(q.supplierCost),
      costCurrency: foreign ? q.costCurrency : BASE_CURRENCY, supplierCostNative: foreign ? q.supplierCost : null, costFxRate: foreign ? q.fxRate : null, costFxSource: foreign ? q.fxSource : null,
      freightCost: q.freightCost, otherCosts: q.otherCosts, taxCost: q.taxCost, customsCost: q.customsCost, packingCost: q.packingCost, wireCost: q.wireCost,
      creditAmount: q.creditAmount, creditSrc: q.creditSrc, transitDays: q.transitDays, incoterm: q.incoterm, paymentTerms: q.paymentTerms,
      promiseText: q.promiseText ?? d.promiseText,
      ...(q.presentedAt ? { quoteSentAt: q.presentedAt, offerValidUntil: validUntil(q) } : {}),
      ...(line ? { sourcingNote: [line, d.sourcingNote].filter(Boolean).join("\n").slice(0, 2000), locatedSupplierId: supplier?.id ?? null } : {}),
    },
  });
  return { sale, freight: money2(q.freightCost) };
}

/** Which DHL and tax calculations belong to this sheet: an option from another source only sees its own; the Need
 *  (and the quotes that go with its source) never sees those made for another source. */
export async function calcWhere(dealId: string, quoteId?: string | null) {
  const qs = await db.quote.findMany({ where: { dealId }, select: optionSelect });
  const me = quoteId ? qs.find((x) => x.id === quoteId) : null;
  if (me && !followsNeed(me, qs)) return { dealId, quoteId: { in: qs.filter((x) => x.number === me.number).map((x) => x.id) } };
  const other = qs.filter((x) => !followsNeed(x, qs)).map((x) => x.id);
  return other.length ? { dealId, OR: [{ quoteId: null }, { quoteId: { notIn: other } }] } : { dealId };
}

/** The supplier country of an option from another source: that source's, when it is a supplier on file. */
export async function optionCountry(dealId: string, quoteId: string): Promise<{ other: boolean; country: string | null }> {
  const qs = await db.quote.findMany({ where: { dealId }, select: optionSelect });
  const me = qs.find((x) => x.id === quoteId);
  if (!me || followsNeed(me, qs)) return { other: false, country: null };
  const s = matchSupplier(me.supplyPrimary, await db.supplier.findMany({ select: { name: true, country: true } }));
  return { other: true, country: s?.country ?? null };
}

// ---------- Where another quote can come from ----------

export type LocatedSource = {
  /** what the button sends: "o:" an answer saved in Abastecimiento · "w:" a seller found on the internet · "s:" the supplier picked in Localizar */
  pick: string; kind: "OPTION" | "LEAD" | "SUPPLIER"; name: string; detail: string | null;
  price: { currency: string; value: number; firm: boolean } | null;
  /** the quote that already uses this source */
  used: { id: string; number: string } | null;
};

/** The sources already located for this Need (answers from suppliers, sellers found on the internet, the supplier
 *  picked in Localizar), each with the quote that already uses it. */
export async function locatedSources(dealId: string): Promise<LocatedSource[]> {
  const [deal, options, leads, quotes] = await Promise.all([
    db.deal.findUnique({ where: { id: dealId }, select: { locatedSupplierId: true } }),
    db.supplyOption.findMany({ where: { dealId, status: "CANDIDATE" }, orderBy: { createdAt: "asc" }, select: { id: true, label: true, price: true, currency: true, supplier: { select: { name: true } } } }),
    db.webLead.findMany({ where: { dealId }, orderBy: [{ sourceAt: { sort: "desc", nulls: "last" } }, { savedAt: "asc" }], select: { id: true, seller: true, country: true, condition: true, price: true, currency: true } }),
    db.quote.findMany({ where: { dealId }, select: optionSelect }),
  ]);
  const located = deal?.locatedSupplierId ? await db.supplier.findUnique({ where: { id: deal.locatedSupplierId }, select: { id: true, name: true, country: true } }) : null;
  const live = liveOptions(quotes).map((o) => o.q);
  const usedBy = (full: string, name: string | null) => {
    const q = live.find((x) => sourceKey(x.supplyPrimary) === sourceKey(full)) ?? (name ? live.find((x) => ` ${sourceKey(x.supplyPrimary)} `.includes(` ${sourceKey(name)} `)) : undefined);
    return q ? { id: q.id, number: q.number } : null;
  };
  const out: LocatedSource[] = options.map((o) => ({
    pick: `o:${o.id}`, kind: "OPTION", name: o.supplier.name, detail: o.label, price: o.price != null ? { currency: o.currency, value: Number(o.price), firm: true } : null, used: usedBy(`${o.supplier.name}: ${o.label}`, null),
  }));
  const seen = new Set(options.map((o) => sourceKey(o.supplier.name)));
  for (const l of leads) {
    if (seen.has(sourceKey(l.seller))) continue;
    seen.add(sourceKey(l.seller));
    out.push({ pick: `w:${l.id}`, kind: "LEAD", name: l.seller, detail: l.country, price: l.price != null ? { currency: l.currency ?? "", value: Number(l.price), firm: false } : null, used: usedBy(l.seller, l.seller) });
  }
  if (located && !seen.has(sourceKey(located.name))) out.push({ pick: `s:${located.id}`, kind: "SUPPLIER", name: located.name, detail: located.country, price: null, used: usedBy(located.name, located.name) });
  return out;
}

export type PickedSource = { text: string; condition: "REFURBISHED" | "USED" | string | null; price: { currency: string; total: number; qty: number | null; src: string | null } | null; validUntil: Date | null };

/** What the person picked (or typed), ready to write on the new quote. A price seen on a web page is a reference,
 *  not an offer: only a price the supplier gave (Abastecimiento) comes along. */
export async function pickedSource(dealId: string, pick: string | null, typed: string | null): Promise<PickedSource | null> {
  const [kind, id] = [pick?.slice(0, 2) ?? "", pick?.slice(2) ?? ""];
  if (kind === "o:") {
    const o = await db.supplyOption.findFirst({ where: { id, dealId, status: "CANDIDATE" }, include: { supplier: { select: { name: true } } } });
    if (!o) return null;
    const ev = (o.evidence ?? {}) as Record<string, { src?: string } | undefined>;
    return { text: `${o.supplier.name}: ${o.label}`.slice(0, 300), condition: o.condition, price: o.price != null ? { currency: o.currency, total: Number(o.price), qty: o.qty, src: ev.price?.src ?? null } : null, validUntil: o.validUntil };
  }
  if (kind === "w:") {
    const l = await db.webLead.findFirst({ where: { id, dealId } });
    if (!l) return null;
    const { supplier } = await supplierOfLead(l);
    return { text: supplier.name, condition: l.condition === "REFURBISHED" || l.condition === "USED" ? l.condition : null, price: null, validUntil: null };
  }
  if (kind === "s:") {
    const s = await db.supplier.findUnique({ where: { id }, select: { name: true } });
    return s ? { text: s.name, condition: null, price: null, validUntil: null } : null;
  }
  return typed ? { text: typed, condition: null, price: null, validUntil: null } : null;
}
