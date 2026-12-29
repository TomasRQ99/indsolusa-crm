import { db } from "./db";
import { addDays } from "./domain";
import { fullAddress, shipPlace } from "./customer-fields";
import { renderDoc } from "./pdf-docs";
import { linesTotal } from "./money";
import { docSplit, readSnap } from "./price-split";
import { needQuote } from "./quote-options";
import { repairItemPrices } from "./item-prices";
import type { DocLine as AskedLine } from "./doc-request";

// The commercial invoice of the United States company, printed BEFORE the delivery so it travels with the goods.
// Same document as /documentos/factura, with the number SOLU set aside for it. The invoice itself is recorded later,
// after the signed delivery: until then it counts for nothing (no collection, no commission).

export type PrepareError = "sin-po" | "sin-precio";
export async function soluInvoicePdf(dealId: string, asked: AskedLine[], number: string, date: Date): Promise<{ pdf: Buffer; total: number } | { error: PrepareError }> {
  await repairItemPrices(dealId);
  const d = await db.deal.findUniqueOrThrow({
    where: { id: dealId },
    select: {
      customerPo: true, owner: { select: { name: true } }, items: { orderBy: { id: "asc" } },
      account: { select: { name: true, address: true, city: true, region: true, postalCode: true, country: true, docLang: true, paymentTermsDays: true, shipSame: true, shipAddress: true, shipCity: true, shipRegion: true, shipPostalCode: true, shipCountry: true } },
      quotes: { where: { status: "ACCEPTED" }, select: { number: true, rev: true, status: true, createdAt: true, presentedAt: true, supplyPrimary: true, lang: true, billTo: true, shipTo: true, splitSnap: true } },
    },
  });
  if (!d.customerPo) return { error: "sin-po" };
  const want = asked.length ? asked : d.items.map((x) => ({ dealItemId: x.id, qty: x.qty }));
  const lines = want.flatMap((l) => { const it = d.items.find((x) => x.id === l.dealItemId); return it && l.qty > 0 ? [{ qty: l.qty, code: it.code, description: it.description, unitPrice: Number(it.unitPrice) }] : []; });
  const total = linesTotal(lines, (l) => l.qty, (l) => l.unitPrice);
  // An invoice with a product at 0 would be wrong on paper: the price is fixed first, on the Need.
  if (!lines.length || lines.some((l) => !(l.unitPrice > 0))) return { error: "sin-precio" };
  const q = needQuote(d.quotes);
  const es = d.account.docLang !== "EN";
  const pdf = await renderDoc({
    kind: "invoice", lang: q?.lang ?? d.account.docLang, number, date, dueAt: addDays(date, d.account.paymentTermsDays), salesRep: d.owner.name,
    billTo: q?.billTo ?? [d.account.name, fullAddress(d.account, es)].filter(Boolean).join("\n"),
    shipTo: q?.shipTo ?? [d.account.name, fullAddress(shipPlace(d.account), es)].filter(Boolean).join("\n"),
    lines, sourceQuote: q ? `${q.number}${q.rev ? ` Rev. ${q.rev}` : ""}` : null, po: d.customerPo, total, balance: total,
    // Same rows as the quote the customer accepted: the product alone, then shipping, duties and packing.
    split: docSplit(lines, readSnap(q?.splitSnap), (q?.lang ?? d.account.docLang) === "EN" ? "EN" : "ES"),
  });
  return { pdf, total };
}
