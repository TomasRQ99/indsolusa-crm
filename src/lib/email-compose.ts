// E1: builds a template email from a SOLU record, so nothing is retyped. Used by the compose page
// (to show it) and by the send action (to rebuild it on the server: what is sent is never taken
// from the browser except the text the person edited).
import { db } from "./db";
import { addWorkingDays } from "./holidays";
import { addDays, today } from "./domain";
import { companyKey, spanishCountry, type CompanyKey } from "./company";
import { canEdit, canEditMoney, canEditOps } from "./permissions";
import { quoteNo } from "./quote";
import type { SessionUser } from "./auth";
import type { RfqItem } from "./rfq";
import { journeyUrgency } from "./urgency";
import { quotePdfName } from "./quote-pdf";
import { asCompany, rfqMail, progressMail, earlyMail, ackMail, deliveryMail, followUpMail, negotiateMail, offerMail, offersMail, paymentMail, type ItemRow, type Mail, type MailLang, type TemplateKey } from "./email-templates";
import { lineAmount, linesTotal, money2 } from "./money";
import { applySplit, quoteSnap, splitLabel } from "./price-split";
import { itemsIn, rfqItemsIn } from "./piece-translate";

export type ComposeCtx = { tpl: TemplateKey; id: string; lang?: MailLang | null; co?: CompanyKey | string | null; /** other quotes of the same Need to send in this same email */ con?: string[] };
/** "a,b" from a link or a hidden field → the ids. */
export const conIds = (v: unknown) => [...new Set(String(v ?? "").split(",").map((x) => x.trim()).filter((x) => /^[a-z0-9]{10,40}$/i.test(x)))].slice(0, 5);
export type Composed = {
  mail: Mail; lang: MailLang; to: string | null; toName: string; about: string;
  dealId: string | null; accountId: string | null; back: string; warn: string | null; canSend: boolean;
  /** E2: what this email is about, to match its reply later. */
  ref: { kind: "RFQR" | "OFFER" | "SPO" | "QUOTE" | "INVOICE" | "NEED" | "LEAD"; id: string; code: string | null; party: "SUPPLIER" | "CUSTOMER"; supplierId: string | null };
  /** Files of the Need that can go attached to this email (photos, PDF). */
  files?: { id: string; name: string; size: number; mime: string }[];
  /** The quote's own PDF, offered as an attachment (ticked by default) on the email that sends the quote. */
  quotePdf?: { name: string } | null;
  /** The other presented quotes of the same Need (options from other sources), and whether this email carries them. */
  options?: { id: string; number: string; total: number; pdf: string; included: boolean }[];
};

const workingDaysAhead = (n: number) => addWorkingDays(today(), n);
const emailOk = (s: string | null | undefined) => !!s && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s.trim());
const pickLang = (forced: MailLang | null | undefined, auto: MailLang): MailLang => forced ?? auto;

/** Builds the email written as the company name the person picked ("Industry Solutions USA" unless told otherwise). */
export function composeFrom(ctx: ComposeCtx, user: SessionUser, from: string): Promise<Composed | null> {
  return db.user.findUnique({ where: { id: user.id }, select: { signaturePhone: true } })
    .then((u) => asCompany(companyKey(ctx.co), () => composeInner(ctx, user, from), u?.signaturePhone));
}

async function composeInner(ctx: ComposeCtx, user: SessionUser, from: string): Promise<Composed | null> {
  const sender = user.name;
  const ui = user.lang === "EN"; // warnings shown to the person in their own language
  const replyBy = workingDaysAhead(2);
  // Every description goes in the language of the email (owner, 2026-11-27), whole for a supplier and at a
  // readable length for a customer.
  const said = <T extends { description: string }>(lang: MailLang, rows: T[]) => itemsIn(lang, rows, user.name);
  const cut = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max).replace(/\s+\S*$/, "")}…`);

  if (ctx.tpl === "FOLLOWUP") {
    const r = await db.rfqRecipient.findUnique({ where: { id: ctx.id }, include: { supplier: { select: { name: true, email: true, country: true } }, rfq: { select: { id: true, code: true, items: true, lang: true, urgent: true, dealId: true, deal: { select: { accountId: true } } } } } });
    if (!r) return null;
    const lang = pickLang(ctx.lang, r.rfq.lang === "ES" || r.rfq.lang === "EN" ? r.rfq.lang : spanishCountry(r.supplier.country) ? "ES" : "EN");
    const items = (await rfqItemsIn(lang, r.rfq.items as RfqItem[], user.name)).map((it) => ({ qty: it.qty, code: it.mpn, brand: it.brand, description: (lang === "EN" ? it.nameEn ?? it.name : it.name).slice(0, 1500) }));
    return {
      mail: followUpMail({ lang, code: r.rfq.code, items, sentAt: r.sentAt, replyBy, sender, from, urgent: r.rfq.urgent }), lang,
      to: r.supplier.email ?? r.email, toName: r.supplier.name, about: `${r.rfq.code} · ${r.supplier.name}`,
      dealId: r.rfq.dealId, accountId: r.rfq.deal?.accountId ?? null, back: `/localizar/rfq/${r.rfq.id}`, ref: { kind: "RFQR", id: r.id, code: r.rfq.code, party: "SUPPLIER", supplierId: r.supplierId },
      warn: r.status === "ANSWERED" ? (ui ? "This supplier already answered." : "Este proveedor ya respondió.") : null, canSend: true,
    };
  }

  if (ctx.tpl === "NEGOTIATE") {
    const o = await db.supplierOffer.findUnique({ where: { id: ctx.id }, include: { supplier: { select: { name: true, email: true, country: true } }, part: { select: { id: true, name: true, nameEn: true, brand: true } }, doc: { select: { reference: true } } } });
    if (!o) return null;
    const lang = pickLang(ctx.lang, spanishCountry(o.supplier.country) ? "ES" : "EN");
    const items = await said(lang, [{ qty: o.qty ?? 1, code: o.codeAsQuoted, brand: o.part.brand, description: (o.description ?? (lang === "EN" ? o.part.nameEn ?? o.part.name : o.part.name)).slice(0, 1500), unitPrice: Number(o.unitPrice) }]);
    return {
      mail: negotiateMail({ lang, theirRef: o.doc?.reference ?? null, items, currency: o.currency, asks: { price: true, lead: true, payment: false }, target: null, replyBy, sender, from }), lang,
      to: o.supplier.email, toName: o.supplier.name, about: `${o.codeAsQuoted} · ${o.supplier.name}`,
      dealId: null, accountId: null, back: `/localizar/${o.part.id}`, ref: { kind: "OFFER", id: o.id, code: o.doc?.reference ?? o.codeAsQuoted, party: "SUPPLIER", supplierId: o.supplierId }, warn: null, canSend: true,
    };
  }

  if (ctx.tpl === "DELIVERY") {
    const p = await db.supplierPO.findUnique({ where: { id: ctx.id }, include: { supplier: { select: { name: true, email: true, country: true } }, lines: { orderBy: { position: "asc" } }, deal: { select: { id: true, accountId: true } } } });
    if (!p) return null;
    const lang = pickLang(ctx.lang, spanishCountry(p.supplier.country) ? "ES" : "EN");
    const items = await said(lang, p.lines.map((l) => ({ qty: l.qty, code: l.code ?? "", description: l.description.slice(0, 1500) })));
    return {
      mail: deliveryMail({ lang, poCode: p.code, proformaRef: p.proformaRef, items: items.length ? items : [{ qty: 1, code: p.code, description: "—" }], promised: p.shipBy ?? p.eta, issue: null, replyBy, sender, from, urgent: !!(await journeyUrgency(p.deal.id)) }), lang,
      to: p.supplier.email, toName: p.supplier.name, about: `${p.code} · ${p.supplier.name}`,
      dealId: p.deal.id, accountId: p.deal.accountId, back: `/compras/${p.id}`, ref: { kind: "SPO", id: p.id, code: p.code, party: "SUPPLIER", supplierId: p.supplierId },
      warn: p.shippedAt ? (ui ? "This order is already marked as shipped." : "Esta orden ya está marcada como despachada.") : null, canSend: true,
    };
  }

  if (ctx.tpl === "OFFER") {
    const q = await db.quote.findUnique({ where: { id: ctx.id }, include: { lines: { orderBy: { position: "asc" } }, deal: { select: { id: true, ownerId: true, accountId: true, desiredResult: true, locatedAt: true, locatedNote: true, files: { orderBy: { createdAt: "asc" }, select: { id: true, name: true, size: true, mime: true } }, contact: { select: { firstName: true, lastName: true, email: true } }, account: { select: { name: true, docLang: true, contacts: { where: { email: { not: null } }, select: { firstName: true, lastName: true, email: true }, take: 1 } } } } } } });
    if (!q) return null;
    const lang = pickLang(ctx.lang, q.lang === "ES" ? "ES" : "EN");
    const c = q.deal.contact?.email ? q.deal.contact : q.deal.account.contacts[0] ?? null;
    // The other options in front of the customer: only presented quotes of this same Need.
    const others = await db.quote.findMany({ where: { dealId: q.dealId, status: "PRESENTED", number: { not: q.number } }, orderBy: { createdAt: "asc" }, include: { lines: { orderBy: { position: "asc" } } } });
    const along = others.filter((x) => (ctx.con ?? []).includes(x.id));
    // The promise SOLU writes by itself only repeats the lead time: in a list of options it is left out.
    const ownPromise = (s: string | null) => !!s && !/^(Delivery \d+ to \d+ days after receipt|Entrega en \d+ a \d+ días después de recibir)/.test(s);
    const offerOf = async (x: (typeof others)[number]) => {
      const said1 = await said(lang, x.lines.map((l) => ({ qty: l.qty, code: l.code ?? "", description: cut(l.description, 600), unitPrice: Number(l.unitPrice) })));
      // Same rows as the PDF that goes attached (owner, 2026-12-29): each product alone, then the shipping, the
      // duties and the packing on rows of their own. The total is the same.
      const sv = said1.length === x.lines.length ? applySplit(x.lines.map((l) => ({ qty: l.qty, unit: money2(l.unitPrice), total: lineAmount(l.qty, l.unitPrice) })), quoteSnap(x), "USD") : null;
      const items: ItemRow[] = sv
        ? [...said1.map((it, n) => ({ ...it, unitPrice: sv.lines[n].unit })), ...sv.extras.map((e) => ({ qty: 1, code: "", description: splitLabel(e.k, lang === "EN" ? "EN" : "ES"), unitPrice: e.amount, extra: true }))]
        : said1;
      return {
        quoteNumber: quoteNo(x), items: items.length ? items : [{ qty: 1, code: "—", description: "—", unitPrice: 0 }], total: linesTotal(items, (l) => l.qty, (l) => l.unitPrice ?? 0),
        leadText: x.leadMinDays != null && x.leadMaxDays != null ? (lang === "EN" ? `${x.leadMinDays}–${x.leadMaxDays} days after your P.O.` : `${x.leadMinDays}–${x.leadMaxDays} días después de su orden de compra`) : null,
        validUntil: addDays(x.presentedAt ?? x.issuedAt ?? x.createdAt, x.validityDays), incoterm: x.incoterm, paymentTerms: x.paymentTerms, condition: x.condition,
        promise: x.promiseText && (!along.length || x.promiseCondition || ownPromise(x.promiseText)) ? `${x.promiseText}${x.promiseCondition ? (lang === "EN" ? `, provided that ${x.promiseCondition}` : `, siempre que ${x.promiseCondition}`) : ""}` : null,
      };
    };
    const own = await offerOf(q);
    const validUntil = own.validUntil;
    const personal = { contactName: c ? c.firstName : null, currency: "USD", sender, from, desiredResult: q.deal.desiredResult, located: q.deal.locatedAt ? q.deal.locatedNote : null, pdfAttached: true };
    const number = [quoteNo(q), ...along.map((x) => quoteNo(x))].join(" + ");
    return {
      mail: along.length ? offersMail({ lang, ...personal, options: [own, ...(await Promise.all(along.map(offerOf)))] }) : offerMail({ lang, ...personal, ...own }), lang,
      options: others.map((x) => ({ id: x.id, number: quoteNo(x), total: linesTotal(x.lines, (l) => l.qty, (l) => l.unitPrice), pdf: quotePdfName(x), included: along.includes(x) })),
      to: c?.email ?? null, toName: c ? `${c.firstName} ${c.lastName}`.trim() : q.deal.account.name, about: `${number} · ${q.deal.account.name}`,
      dealId: q.deal.id, accountId: q.deal.accountId, back: `/cotizaciones/${q.id}`, ref: { kind: "QUOTE", id: q.id, code: q.number, party: "CUSTOMER", supplierId: null },
      warn: !q.lines.length ? (ui ? "This quote has no product lines yet: add them before sending." : "Esta cotización aún no tiene productos: agrégalos antes de enviarla.") : q.status === "DRAFT" ? (ui ? "This quote is still a draft: present it first so its price is protected." : "Esta cotización aún es borrador: preséntala primero para proteger su precio.") : validUntil < today() ? (ui ? "This quote's validity has expired." : "La validez de esta cotización ya venció.") : null,
      canSend: q.lines.length > 0 && canEdit(user, q.deal.ownerId),
      files: q.deal.files, quotePdf: { name: quotePdfName(q) },
    };
  }

  if (ctx.tpl === "ACK") {
    const d = await db.deal.findUnique({ where: { id: ctx.id }, select: { id: true, code: true, title: true, ownerId: true, accountId: true, machine: true, nextMoveDate: true, items: { select: { qty: true, code: true, description: true } }, files: { orderBy: { createdAt: "asc" }, select: { id: true, name: true, size: true, mime: true } }, contact: { select: { firstName: true, lastName: true, email: true } }, account: { select: { name: true, docLang: true, contacts: { where: { email: { not: null } }, select: { firstName: true, lastName: true, email: true }, take: 1 } } } } });
    if (!d) return null;
    // This first email goes in the language the person works in (they are talking to this customer), unless they switch it.
    const lang = pickLang(ctx.lang, user.lang === "EN" ? "EN" : "ES");
    const c = d.contact?.email ? d.contact : d.contact ?? d.account.contacts[0] ?? null;
    const items = await said(lang, d.items.map((l) => ({ qty: l.qty, code: l.code ?? "", description: cut(l.description, 600) })));
    return {
      mail: ackMail({ lang, code: d.code, contactName: c ? c.firstName : null, customer: d.account.name, need: d.title, items, machine: d.machine, followUp: d.nextMoveDate && d.nextMoveDate >= today() ? d.nextMoveDate : null, sender, from }), lang,
      to: c?.email ?? null, toName: c ? `${c.firstName} ${c.lastName}`.trim() : d.account.name, about: `${d.code ?? ""} · ${d.account.name}`.replace(/^ · /, ""),
      dealId: d.id, accountId: d.accountId, back: `/deals/${d.id}?tab=need`, ref: { kind: "NEED", id: d.id, code: d.code, party: "CUSTOMER", supplierId: null },
      warn: null, canSend: canEdit(user, d.ownerId), files: d.files,
    };
  }

  // Good news to the customer: a purchase for their Need arrived earlier than expected or right on time (id = the
  // supplier PO). A late arrival is told from the delay notice of the Need, not from here.
  if (ctx.tpl === "EARLY") {
    const p = await db.supplierPO.findUnique({ where: { id: ctx.id }, select: { id: true, code: true, earlyDays: true, lines: { orderBy: { position: "asc" }, select: { qty: true, code: true, description: true } }, deal: { select: { id: true, code: true, title: true, ownerId: true, accountId: true, promisedDate: true, internal: true, contact: { select: { firstName: true, lastName: true, email: true } }, account: { select: { name: true, contacts: { where: { email: { not: null } }, select: { firstName: true, lastName: true, email: true }, take: 1 } } }, customerPos: { orderBy: { createdAt: "desc" }, take: 1, select: { number: true } } } } } });
    if (!p || p.earlyDays == null || p.earlyDays < 0 || p.deal.internal) return null;
    const d = p.deal;
    const lang = pickLang(ctx.lang, user.lang === "EN" ? "EN" : "ES");
    const c = d.contact?.email ? d.contact : d.contact ?? d.account.contacts[0] ?? null;
    const items = await said(lang, p.lines.map((l) => ({ qty: l.qty, code: l.code ?? "", description: cut(l.description, 600) })));
    return {
      mail: earlyMail({ lang, code: d.code, contactName: c ? c.firstName : null, customer: d.account.name, need: d.title, items, days: p.earlyDays, promised: d.promisedDate && d.promisedDate > today() ? d.promisedDate : null, customerPo: d.customerPos[0]?.number ?? null, sender, from }), lang,
      to: c?.email ?? null, toName: c ? `${c.firstName} ${c.lastName}`.trim() : d.account.name, about: `${d.code ?? ""} · ${d.account.name}`.replace(/^ · /, ""),
      dealId: d.id, accountId: d.accountId, back: `/compras/${p.id}#anticipada`, ref: { kind: "SPO", id: p.id, code: p.code, party: "CUSTOMER", supplierId: null },
      warn: null, canSend: canEditOps(user, d.ownerId),
    };
  }

  if (ctx.tpl === "PROGRESS") {
    const d = await db.deal.findUnique({ where: { id: ctx.id }, select: { id: true, code: true, title: true, ownerId: true, accountId: true, machine: true, desiredResult: true, nextMoveDate: true, locatedAt: true, locatedNote: true, sourcingNote: true, supplierCost: true, items: { select: { qty: true, code: true, description: true } }, files: { orderBy: { createdAt: "asc" }, select: { id: true, name: true, size: true, mime: true } }, quotes: { select: { status: true } }, _count: { select: { supplierPos: { where: { cancelledAt: null } } } }, contact: { select: { firstName: true, lastName: true, email: true } }, account: { select: { name: true, contacts: { where: { email: { not: null } }, select: { firstName: true, lastName: true, email: true }, take: 1 } } } } });
    if (!d) return null;
    const lang = pickLang(ctx.lang, user.lang === "EN" ? "EN" : "ES");
    const c = d.contact?.email ? d.contact : d.contact ?? d.account.contacts[0] ?? null;
    const items = await said(lang, d.items.map((l) => ({ qty: l.qty, code: l.code ?? "", description: cut(l.description, 600) })));
    const sourced = !!d.sourcingNote || Number(d.supplierCost) > 0 || d._count.supplierPos > 0;
    const stage = d.quotes.some((q) => q.status === "PRESENTED" || q.status === "ACCEPTED") ? "QUOTED" as const : sourced ? "PRICING" as const : d.locatedAt ? "SOURCING" as const : "LOCATING" as const;
    return {
      mail: progressMail({ lang, code: d.code, contactName: c ? c.firstName : null, customer: d.account.name, need: d.title, desiredResult: d.desiredResult, items, machine: d.machine, located: d.locatedNote, isLocated: !!d.locatedAt, stage, ask: { partNumber: !d.locatedAt && !d.items.some((x) => !!x.code), photo: !d.locatedAt && d.files.length === 0 }, followUp: d.nextMoveDate && d.nextMoveDate >= today() ? d.nextMoveDate : null, sender, from }), lang,
      to: c?.email ?? null, toName: c ? `${c.firstName} ${c.lastName}`.trim() : d.account.name, about: `${d.code ?? ""} · ${d.account.name}`.replace(/^ · /, ""),
      dealId: d.id, accountId: d.accountId, back: `/deals/${d.id}?tab=locate`, ref: { kind: "NEED", id: d.id, code: d.code, party: "CUSTOMER", supplierId: null },
      warn: null, canSend: canEdit(user, d.ownerId), files: d.files,
    };
  }

  // A seller found by the internet search (Localizar repuestos): the company's request-for-quotation template, with
  // the piece of the Need the seller was saved on (or the piece that was searched) and where we saw it on their site.
  if (ctx.tpl === "SELLER") {
    const l = await db.webLead.findUnique({ where: { id: ctx.id }, include: { hunt: { select: { id: true, query: true, answers: true, understood: true, dealId: true } } } });
    if (!l) return null;
    const dealId = l.dealId ?? l.hunt.dealId;
    const d = dealId ? await db.deal.findUnique({ where: { id: dealId }, select: { id: true, code: true, ownerId: true, accountId: true, items: { select: { qty: true, code: true, description: true } }, files: { orderBy: { createdAt: "asc" }, select: { id: true, name: true, size: true, mime: true } } } }) : null;
    const lang = pickLang(ctx.lang, spanishCountry(l.country) ? "ES" : "EN");
    const und = (l.hunt.understood ?? {}) as { partNumber?: string | null; brand?: string | null; what?: string };
    const qty = Math.max(1, Math.round(Number(String((l.hunt.answers as { qty?: string } | null)?.qty ?? "").replace(/[^\d.]/g, "")) || 1));
    const searched = [{ qty, code: l.mpnSeen ?? und.partNumber ?? "", brand: und.brand ?? null, description: (und.what || l.hunt.query).slice(0, 400) }];
    // The seller gets the whole specification (the company template carries long descriptions), and the brand the
    // search understood goes on the piece that was searched (the Need's items have no brand of their own).
    const flat = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const wanted = [l.mpnSeen, und.partNumber, l.hunt.query].map(flat).filter((x) => x.length >= 3);
    const rows = d && d.items.length
      ? d.items.map((x) => ({ qty: x.qty, code: x.code ?? "", brand: und.brand && (d.items.length === 1 || wanted.some((w) => flat(x.code).includes(w) || (!!flat(x.code) && w.includes(flat(x.code))))) ? und.brand : null, description: x.description.slice(0, 1500) }))
      : searched;
    // The descriptions go in the language of the email: a seller abroad cannot read a Spanish description.
    const items = await said(lang, rows);
    const code = d?.code ?? `W-${l.id.slice(-6).toUpperCase()}`;
    const notes = lang === "EN" ? `We saw this item listed on your website: ${l.url}` : `Vimos este producto publicado en su sitio web: ${l.url}`;
    const hasMail = emailOk(l.email);
    return {
      mail: rfqMail({ lang, code, items, neededBy: replyBy, notes, sender, from, urgent: d ? !!(await journeyUrgency(d.id)) : false }), lang,
      to: hasMail ? l.email : null, toName: l.seller, about: `${l.seller} · ${items[0].code || l.hunt.query}`.slice(0, 120),
      dealId: d?.id ?? null, accountId: d?.accountId ?? null, back: `/localizar/internet/${l.hunt.id}?l=${l.id}`,
      ref: { kind: "LEAD", id: l.id, code, party: "SUPPLIER", supplierId: l.supplierId },
      warn: hasMail ? null : l.contactUrl
        ? (ui ? `No email was seen for this seller. Type it under “To” if you have it, or copy the text below into their contact form: ${l.contactUrl}` : `No se vio un correo de este vendedor. Escríbelo en «Para» si lo tienes, o copia el texto de abajo en su formulario de contacto: ${l.contactUrl}`)
        : (ui ? "No email was seen for this seller. Type it under “To” if you have it." : "No se vio un correo de este vendedor. Escríbelo en «Para» si lo tienes."),
      canSend: d ? canEdit(user, d.ownerId) : true, files: d?.files,
    };
  }

  if (ctx.tpl === "PAYMENT") {
    const inv = await db.invoice.findUnique({ where: { id: ctx.id }, include: { applications: { select: { amount: true, payment: { select: { reconciledAt: true } } } }, promises: { orderBy: { createdAt: "desc" }, take: 1, select: { promisedFor: true } }, deal: { select: { id: true, ownerId: true, customerPo: true, contact: { select: { firstName: true, lastName: true, email: true } } } }, account: { select: { name: true, billingContact: true, contacts: { where: { email: { not: null } }, select: { firstName: true, lastName: true, email: true }, take: 1 } } } } });
    if (!inv) return null;
    const lang = pickLang(ctx.lang, inv.docLang === "ES" ? "ES" : "EN");
    // Only reconciled payments reduce the balance: a receipt alone never means paid.
    const paid = inv.applications.filter((a) => a.payment.reconciledAt).reduce((s, a) => s + Number(a.amount), 0);
    const due = Math.max(0, Number(inv.amount) - paid);
    const billing = emailOk(inv.account.billingContact) ? inv.account.billingContact!.trim() : null;
    const c = inv.deal.contact?.email ? inv.deal.contact : inv.account.contacts[0] ?? null;
    return {
      mail: paymentMail({ lang, invoiceNumber: inv.number, contactName: billing ? null : c?.firstName ?? null, amountDue: due, currency: "USD", dueAt: inv.dueAt, customerPo: inv.deal.customerPo, promisedFor: inv.promises[0] && inv.promises[0].promisedFor < today() ? inv.promises[0].promisedFor : null, sender, from }), lang,
      to: billing ?? c?.email ?? null, toName: billing ? inv.account.name : c ? `${c.firstName} ${c.lastName}`.trim() : inv.account.name, about: `${inv.number} · ${inv.account.name}`,
      dealId: inv.deal.id, accountId: inv.accountId, back: `/administracion/cobrar?f=${inv.id}`, ref: { kind: "INVOICE", id: inv.id, code: inv.number, party: "CUSTOMER", supplierId: null },
      warn: due <= 0 ? (ui ? "This invoice has no open balance." : "Esta factura no tiene saldo pendiente.") : null,
      canSend: canEditMoney(user, inv.deal.ownerId),
    };
  }
  return null;
}
