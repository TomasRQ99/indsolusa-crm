// The printable Quote as a PDF file: the same document the "Ver PDF" button opens, also attached to the email that
// sends the quote to the customer (owner, 2026-11-19: "agregar PDF de la cotización al correo").
import { db } from "./db";
import { today } from "./domain";
import { renderDoc, type DocLang } from "./pdf-docs";
import { quoteDocView } from "./sellers";
import { priceIncludes } from "./cost-lines";
import { applySplit, quoteSnap, splitLabel } from "./price-split";

/** "Price includes" is printed on drafts and on quotes presented from the day it was added (owner, 2026-11-19).
 *  A quote the customer already received keeps the document they received. */
const INCLUDES_SINCE = new Date("2026-11-19T00:00:00Z");
const printsIncludes = (q: { status: string; presentedAt: Date | null }) => q.status === "DRAFT" || (!!q.presentedAt && q.presentedAt >= INCLUDES_SINCE);

export async function quotePdf(id: string, langOverride?: DocLang | null): Promise<{ name: string; data: Buffer; draft: boolean } | null> {
  const q = await db.quote.findUnique({ where: { id }, include: { lines: { orderBy: { position: "asc" } }, deal: { select: { sellerKey: true, owner: { select: { name: true } } } } } });
  if (!q) return null;
  const lang: DocLang = langOverride === "ES" || langOverride === "EN" ? langOverride : q.lang;
  const view = await quoteDocView(q, q.deal.sellerKey);
  // The split (owner, 2026-12-29): the same lines and the same total, with the product alone on each row and the
  // shipping, duties and packing on rows of their own. In the document's currency.
  const sv = applySplit(q.lines.map((l, n) => ({ qty: l.qty, unit: view.money.lines[n].unit, total: view.money.lines[n].total })), quoteSnap(q), view.money.currency);
  const split = sv ? { lines: sv.lines, extras: sv.extras.map((x) => ({ label: splitLabel(x.k, lang), amount: x.amount })) } : null;
  const pdf = await renderDoc({
    kind: "quote", lang, number: q.number, rev: q.rev, date: q.issuedAt ?? today(), salesRep: q.deal.owner.name,
    billTo: q.billTo ?? "", shipTo: q.shipTo ?? "",
    lines: q.lines.map((l) => ({ qty: l.qty, code: l.code, description: l.description, unitPrice: Number(l.unitPrice) })),
    draft: q.status === "DRAFT", leadMinDays: q.leadMinDays, leadMaxDays: q.leadMaxDays, incoterm: q.incoterm, paymentTerms: q.paymentTerms,
    validityDays: q.validityDays, condition: q.condition, includes: printsIncludes(q) ? priceIncludes(q, lang) : null, issuer: view.issuer.name ? view.issuer : undefined, money: view.money, split,
  });
  return { name: quotePdfName(q), data: Buffer.from(pdf), draft: q.status === "DRAFT" };
}

export const quotePdfName = (q: { number: string | number; rev: number; status: string }) => `Quote-${q.number}${q.rev ? `-Rev${q.rev}` : ""}.pdf`;
