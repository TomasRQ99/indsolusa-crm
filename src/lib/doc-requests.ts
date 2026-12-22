import type { Prisma } from "@prisma/client";
import type { SessionUser } from "./auth";
import type { I18n } from "./i18n";
import { db } from "./db";
import { today } from "./domain";
import { canPrepareDocs, isMoneyRole, canManageAll } from "./permissions";
import { noLongerFits, pickRequest, sameLines, wantsOf, type DocLine } from "./doc-request";

// Documents asked of accounting: reading them and tying each request to its dispatch and its delivery.
// The rules are in doc-request.ts; the steps people take, in administracion/documentos/actions.ts.

type Tx = Prisma.TransactionClient;

/** Never selects the bytes of a file: those only travel through the download route. */
export const docInclude = {
  deal: { select: { id: true, code: true, title: true, ownerId: true, accountId: true, sellerKey: true, customerPo: true, promisedDate: true, account: { select: { id: true, name: true } } } },
  dispatchOrder: { select: { id: true, code: true, dispatchedAt: true, deliveredAt: true } },
  delivery: { select: { id: true, code: true, deliveredAt: true, invoice: { select: { id: true, number: true } } } },
  requestedBy: { select: { name: true } },
  takenBy: { select: { id: true, name: true } },
  files: { where: { supersededAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, kind: true, name: true, size: true, uploadedByName: true, createdAt: true } },
} satisfies Prisma.DocRequestInclude;
export type DocRow = Prisma.DocRequestGetPayload<{ include: typeof docInclude }>;

export const linesOf = (r: { lines: unknown }) => (Array.isArray(r.lines) ? (r.lines as DocLine[]) : []);
export const factsOf = (r: DocRow) => ({ state: r.state, takenById: r.takenById, wantsInvoice: r.wantsInvoice, left: !!r.dispatchOrder?.dispatchedAt || !!r.delivery, invoiced: !!r.delivery?.invoice });

/** DOC-2612-0007. The sequence restarts each month, like the other codes. */
export async function nextRequestCode(tx: Tx) {
  const T = today();
  const start = `DOC-${String(T.getUTCFullYear()).slice(2)}${String(T.getUTCMonth() + 1).padStart(2, "0")}-`;
  const last = await tx.docRequest.findFirst({ where: { code: { startsWith: start } }, orderBy: { code: "desc" }, select: { code: true } });
  return `${start}${String(last ? Number(last.code.slice(start.length)) + 1 : 1).padStart(4, "0")}`;
}

const free = { state: { not: "CANCELLED" }, dispatchOrderId: null, deliveryId: null } as const;
/** A dispatch was created: the request already made for the same units goes with it. */
export async function linkToOrder(tx: Tx, dealId: string, orderId: string, lines: { dealItemId: string; qty: number }[]) {
  const r = pickRequest(await tx.docRequest.findMany({ where: { dealId, ...free } }), lines);
  if (r) await tx.docRequest.update({ where: { id: r.id }, data: { dispatchOrderId: orderId } });
}
/** The goods were delivered: the request of that dispatch, or the free one for the same units, goes with the delivery. */
export async function linkToDelivery(tx: Tx, dealId: string, deliveryId: string, lines: { dealItemId: string; qty: number }[], orderId: string | null = null) {
  if (orderId) {
    const n = await tx.docRequest.updateMany({ where: { dispatchOrderId: orderId, state: { not: "CANCELLED" } }, data: { deliveryId } });
    if (n.count) return;
  }
  const r = pickRequest(await tx.docRequest.findMany({ where: { dealId, ...free } }), lines);
  if (r) await tx.docRequest.update({ where: { id: r.id }, data: { deliveryId } });
}

export type Prepared = { id: string; code: string; number: string; date: Date | null; total: number | null; currency: string | null; ready: boolean; fits: boolean };
/** The invoice accounting prepared before this delivery, so nobody types it again. `fits` is false when it was made
 *  for other units than the ones delivered: then its details are not used and the screen says so. */
export async function preparedInvoice(deliveryId: string, tx: Tx | typeof db = db): Promise<Prepared | null> {
  const r = await tx.docRequest.findFirst({ where: { deliveryId, wantsInvoice: true, invoiceNumber: { not: null }, state: { not: "CANCELLED" } }, orderBy: { requestedAt: "desc" }, select: { id: true, code: true, state: true, lines: true, invoiceNumber: true, invoiceDate: true, invoiceTotal: true, invoiceCurrency: true, delivery: { select: { lines: { select: { dealItemId: true, qty: true } } } } } });
  if (!r) return null;
  return { id: r.id, code: r.code, number: r.invoiceNumber!, date: r.invoiceDate, total: r.invoiceTotal == null ? null : Number(r.invoiceTotal), currency: r.invoiceCurrency, ready: r.state === "READY", fits: sameLines(linesOf(r), r.delivery?.lines ?? []) };
}

/** Units of a Need that already went out or are in an open dispatch. */
export const takenUnits = (d: { deliveries: { lines: { dealItemId: string; qty: number }[] }[]; dispatchOrders: { cancelledAt: Date | null; deliveredAt: Date | null; lines: unknown }[] }) =>
  [...d.deliveries.flatMap((x) => x.lines), ...d.dispatchOrders.filter((o) => !o.cancelledAt && !o.deliveredAt).flatMap(linesOf)];
const unitsSelect = { items: { select: { id: true, qty: true } }, deliveries: { select: { lines: { select: { dealItemId: true, qty: true } } } }, dispatchOrders: { select: { cancelledAt: true, deliveredAt: true, lines: true } } } satisfies Prisma.DealSelect;
/** Invoices accounting made for units that are not the ones that went: they match no delivery of this Need. */
export async function looseInvoices(dealId: string) {
  const d = await db.deal.findUnique({ where: { id: dealId }, select: { ...unitsSelect, docRequests: { where: { state: { not: "CANCELLED" }, invoiceNumber: { not: null }, dispatchOrderId: null, deliveryId: null }, select: { id: true, code: true, state: true, invoiceNumber: true, dispatchOrderId: true, deliveryId: true, lines: true } } } });
  return d ? d.docRequests.filter((r) => noLongerFits({ ...r, lines: linesOf(r) }, d.items, takenUnits(d))).map((r) => ({ id: r.id, code: r.code, number: r.invoiceNumber! })) : [];
}

/** The number and date for an invoice SOLU issues now: the ones already printed on the paper that travelled, when there
 *  are any for these same units; otherwise null and the caller takes the next number of the sequence. */
export async function preparedNumber(tx: Tx, deliveryId: string): Promise<{ number: string; date: Date | null } | null> {
  const p = await preparedInvoice(deliveryId, tx);
  if (!p || !p.ready || !p.fits) return null;
  return (await tx.invoice.findUnique({ where: { number: p.number }, select: { id: true } })) ? null : { number: p.number, date: p.date };
}

/** What waits for THIS person: accounting sees what is asked of it; whoever asked sees the answer or the documents. */
export async function docAttention(user: SessionUser, i: I18n) {
  const { t } = i;
  const prep = canPrepareDocs(user);
  const money = isMoneyRole(user.role);
  const [open, mine, accountants] = await Promise.all([
    prep ? db.docRequest.findMany({ where: { state: { in: ["REQUESTED", "IN_PROGRESS"] }, OR: [{ takenById: null }, { takenById: user.id }] }, orderBy: { requestedAt: "asc" }, take: 40, select: { id: true, code: true, state: true, takenById: true, wantsRemision: true, wantsInvoice: true, answer: true, deal: { select: { account: { select: { name: true } } } } } }) : Promise.resolve([]),
    db.docRequest.findMany({
      where: { AND: [{ OR: [{ requestedById: user.id }, { deal: { ownerId: user.id } }] }, { OR: [{ state: "RETURNED" }, { state: "READY", deliveryId: null, OR: [{ dispatchOrderId: null }, { dispatchOrder: { dispatchedAt: null } }] }] }] },
      orderBy: { requestedAt: "asc" }, take: 40, select: { id: true, code: true, state: true, question: true, dispatchOrderId: true, deliveryId: true, lines: true, dealId: true, deal: { select: { account: { select: { name: true } }, ...unitsSelect } } },
    }),
    // Gerencia can prepare them too, but its bell only rings when nobody in accounting could.
    prep && !money ? db.user.count({ where: { active: true, role: { in: ["FINANZAS", "ADMINISTRACION"] } } }) : Promise.resolve(0),
  ]);
  const W = (r: { wantsRemision: boolean; wantsInvoice: boolean }) => { const w = wantsOf(r); return t(w.es, w.en).toLowerCase(); };
  const toDo = open.filter((r) => money || accountants === 0 || r.takenById === user.id);
  return {
    accounting: toDo.map((r) => ({ key: `dq${r.id}`, tone: "attn" as const, href: `/administracion/documentos/${r.id}`, text: r.answer && r.takenById ? t(`Respondieron tu pregunta: ${r.code} · ${r.deal.account.name}`, `Your question was answered: ${r.code} · ${r.deal.account.name}`) : t(`Elaborar ${W(r)}: ${r.code} · ${r.deal.account.name}`, `Prepare ${W(r)}: ${r.code} · ${r.deal.account.name}`) })),
    asked: mine.map((r) => r.state === "RETURNED"
      ? { key: `dr${r.id}`, tone: "attn" as const, href: `/administracion/documentos/${r.id}#pregunta`, text: t(`Contabilidad pregunta (${r.code} · ${r.deal.account.name}): ${r.question ?? ""}`, `Accounting asks (${r.code} · ${r.deal.account.name}): ${r.question ?? ""}`) }
      : noLongerFits({ ...r, lines: linesOf(r) }, r.deal.items, takenUnits(r.deal))
      ? { key: `dx${r.id}`, tone: "attn" as const, href: `/administracion/documentos/${r.id}`, text: t(`Los documentos ${r.code} (${r.deal.account.name}) se hicieron para otras unidades: pídelos de nuevo o cancela la solicitud`, `Documents ${r.code} (${r.deal.account.name}) were made for other units: request them again or cancel the request`) }
      : { key: `dl${r.id}`, tone: "ok" as const, href: r.dispatchOrderId ? `/operaciones/despachos/${r.dispatchOrderId}` : `/deals/${r.dealId}/despacho#operaciones`, text: t(`Documentos listos: ${r.code} · ${r.deal.account.name}. Ya puede salir el pedido`, `Documents ready: ${r.code} · ${r.deal.account.name}. The order can leave now`) }),
  };
}

/** May this person ask for documents of this Need, answer accounting or cancel? Same rule as the dispatch itself. */
export const canAskDocs = (user: SessionUser, r: { requestedById?: string; deal: { ownerId: string } }) =>
  canManageAll(user) || user.role === "NEGOCIADOR_OPERATIVO" || user.id === r.deal.ownerId || user.id === r.requestedById || (user.covering?.includes(r.deal.ownerId) ?? false);
