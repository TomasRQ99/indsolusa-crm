import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { cleanCountry } from "./customer-fields";
import { sellerOf } from "./sellers";
import { bankDiscrepancies, paymentState, today } from "./domain";
import { money2, sumMoney } from "./money";
import { spoTotal } from "./purchasing";
import { itemsOfOrder, orderStatus, type Place, type Ref, type StatusIn, type StatusOut } from "./order-status";
import { cancelInOf, resolvedOf } from "./order-cancels";
import { cancelItems, firstOpen } from "./order-cancel";

// Every supplier order and its status (OPERACIONES → Comprar → Compras): reading each order's records into the
// facts the rule in order-status.ts needs. Nothing is stored: the status is worked out every time.

const listInclude = {
  supplier: true,
  lines: { orderBy: { position: "asc" }, select: { code: true, description: true, qty: true, unitCost: true } },
  requirements: { orderBy: { position: "asc" }, include: { payments: { orderBy: { createdAt: "asc" }, include: { executions: true } } } },
  payments: { orderBy: { createdAt: "asc" }, include: { executions: true } },
  shipments: { orderBy: { createdAt: "asc" }, select: { id: true, code: true, toCustomer: true, pickedUpAt: true, departedAt: true, deliveredAt: true, receipt: true } },
  receipts: { orderBy: { receivedAt: "asc" }, select: { receivedAt: true, lines: { select: { qtyReceived: true } } } },
  deal: {
    select: {
      id: true, code: true, title: true, ownerId: true, sellerKey: true, internal: true, customerPo: true, resultState: true,
      owner: { select: { id: true, name: true } },
      account: { select: { id: true, name: true } },
      items: { orderBy: { id: "asc" }, select: { id: true, code: true, description: true, qty: true } },
      deliveries: { select: { id: true, deliveredAt: true, lines: { select: { dealItemId: true, qty: true } }, invoice: { select: { id: true } } } },
      dispatchOrders: { where: { cancelledAt: null, deliveredAt: null, deliveryId: null }, orderBy: { createdAt: "asc" }, select: { id: true, code: true, createdAt: true, dispatchedAt: true, lines: true } },
      docRequests: { where: { state: { not: "CANCELLED" }, deliveryId: null }, orderBy: { requestedAt: "desc" }, select: { id: true, code: true, state: true, requestedAt: true, readyAt: true, lines: true } },
      orderClosings: { where: { reopenedAt: null }, orderBy: { closedAt: "desc" }, take: 1, select: { closedAt: true } },
    },
  },
} satisfies Prisma.SupplierPOInclude;
type Spo = Prisma.SupplierPOGetPayload<{ include: typeof listInclude }>;

const itemIds = (lines: Prisma.JsonValue) => (Array.isArray(lines) ? lines : []).map((l) => (l as { dealItemId?: string })?.dealItemId).filter((x): x is string => !!x);
const touches = (lines: Prisma.JsonValue, mine: Set<string>) => { const ids = itemIds(lines); return ids.length === 0 || ids.some((id) => mine.has(id)); };
const earliest = (ds: (Date | null | undefined)[]) => ds.reduce<Date | null>((m, d) => (d && (!m || d < m) ? d : m), null);
const latest = (ds: (Date | null | undefined)[]) => ds.reduce<Date | null>((m, d) => (d && (!m || d > m) ? d : m), null);

/** The facts of one order, as the rule reads them. */
function factsOf(spo: Spo, home: string | null, now: Date): StatusIn {
  const d = spo.deal;
  const mine = itemsOfOrder(spo.lines, d.items);
  const ids = new Set(mine.map((it) => it.id));

  const milestones = spo.requirements.map((r) => {
    const live = r.payments.at(-1) ?? null;
    const st = live ? paymentState({ ...live, discrepancies: bankDiscrepancies(spo.supplier, live).length, executions: live.executions }) : "REQUIRED";
    return { label: r.label, paid: st === "DONE", stopped: st === "VERIFY" || st === "UNCERTAIN", dueBy: r.dueBy };
  });

  // Goods at the customer: this order's products, in every delivery of the Need.
  const dels = d.deliveries.filter((x) => x.lines.some((l) => ids.has(l.dealItemId)));
  const got = (id: string) => dels.reduce((n, x) => n + x.lines.filter((l) => l.dealItemId === id).reduce((a, l) => a + l.qty, 0), 0);
  const some = mine.some((it) => got(it.id) > 0);
  const all = mine.length > 0 && mine.every((it) => got(it.id) >= it.qty);
  const waived = d.resultState === "NO_LONGER_RELEVANT";

  // The shipment on its way: the first one not yet received (to us) or confirmed (by the customer).
  const open = spo.shipments.filter((s) => s.receipt !== "CONFIRMED");
  const s = open.find((x) => !x.toCustomer) ?? open[0] ?? null;

  const orders = d.dispatchOrders.filter((o) => touches(o.lines, ids));
  const left = orders.find((o) => o.dispatchedAt);
  const reqs = d.docRequests.filter((r) => touches(r.lines, ids));
  const req = reqs[0] ?? null;

  const cOpen = spo.cancelledAt ? firstOpen(cancelItems(cancelInOf(spo), resolvedOf(spo.cancelResolved))) : null;

  return {
    now,
    cancelledAt: spo.cancelledAt,
    cancelOpen: cOpen && cOpen.kind !== "STOPPED" ? { kind: cOpen.kind, ref: cOpen.ref ?? null } : null,
    stock: d.internal,
    local: !!home && cleanCountry(spo.supplier.country) === home,
    createdAt: spo.createdAt,
    releasedAt: spo.releasedAt,
    sentAt: spo.sentAt,
    confirmedAt: spo.confirmedAt,
    shipBy: spo.shipBy,
    milestones,
    firstPaidAt: earliest(spo.payments.map((p) => p.executedAt)),
    shippedAt: spo.shippedAt ?? earliest(spo.shipments.flatMap((x) => [x.pickedUpAt, x.departedAt])),
    shipment: s ? { id: s.id, code: s.code, direct: s.toCustomer, carrierDeliveredAt: s.deliveredAt } : null,
    partReceivedAt: !spo.receivedAt && spo.receipts.length ? spo.receipts[0].receivedAt : null,
    receivedAt: spo.receivedAt,
    docs: req ? { state: req.state === "READY" ? "READY" : req.state === "RETURNED" ? "RETURNED" : "OPEN", since: req.state === "READY" ? req.readyAt ?? req.requestedAt : req.requestedAt, ref: { id: req.id, code: req.code } } : { state: "NONE", since: null, ref: null },
    dispatch: left ? { state: "LEFT", since: left.dispatchedAt, ref: { id: left.id, code: left.code } } : orders[0] ? { state: "PLANNED", since: orders[0].createdAt, ref: { id: orders[0].id, code: orders[0].code } } : { state: "NONE", since: null, ref: null },
    delivered: { state: all || (waived && some) ? "FULL" : some ? "PARTIAL" : "NONE", since: latest(dels.map((x) => x.deliveredAt)) },
    invoiced: dels.length > 0 && dels.every((x) => !!x.invoice),
    closedAt: d.orderClosings[0]?.closedAt ?? null,
  };
}

export type OrderRow = {
  id: string; code: string; version: number; currency: string; total: number; paid: number;
  /** The order's date: released, or created while it is a draft. */
  date: Date;
  supplier: { id: string; name: string };
  deal: { id: string; code: string | null; title: string; customerPo: string | null; stock: boolean };
  account: { id: string; name: string };
  owner: { id: string; name: string };
  st: StatusOut;
  /** What the search box looks in. */
  hay: (string | null)[];
};

/** Every supplier order with its status, newest first. */
export async function loadOrderRows(): Promise<OrderRow[]> {
  const now = today();
  const spos = await db.supplierPO.findMany({ include: listInclude, orderBy: { createdAt: "desc" } });
  const homes = new Map<string, string | null>();
  for (const k of new Set(spos.map((s) => s.deal.sellerKey ?? ""))) homes.set(k, cleanCountry((await sellerOf(k || null)).country));
  return spos.map((spo) => {
    const d = spo.deal;
    const priced = spo.lines.length > 0 && spo.lines.some((l) => Number(l.unitCost) > 0);
    return {
      id: spo.id, code: spo.code, version: spo.version, currency: spo.currency,
      total: priced ? spoTotal(spo.lines) : money2(spo.amount),
      paid: sumMoney(spo.payments.filter((p) => p.executedAt).map((p) => p.amount)),
      date: spo.releasedAt ?? spo.createdAt,
      supplier: { id: spo.supplier.id, name: spo.supplier.name },
      deal: { id: d.id, code: d.code, title: d.title, customerPo: d.customerPo, stock: d.internal },
      account: d.account,
      owner: d.owner,
      st: orderStatus(factsOf(spo, homes.get(d.sellerKey ?? "") ?? null, now)),
      hay: [spo.code, d.code, d.title, d.account.name, spo.supplier.name, d.customerPo, d.owner.name, ...spo.lines.flatMap((l) => [l.code, l.description])],
    };
  });
}

/** Where a next step is done. */
export function placeHref(place: Place, r: { id: string; deal: { id: string } }, ref?: Ref | null): string {
  const spo = `/compras/${r.id}`, need = `/deals/${r.deal.id}`;
  switch (place) {
    case "ORDER": return `${spo}#orden`;
    case "ORDER_FACTS": return `${spo}#hechos`;
    case "ORDER_CONFIRM": return `${spo}#confirmacion`;
    case "ORDER_PAY": return `${spo}#plan-pago`;
    case "ORDER_RECEIPT": return `${spo}#recepcion`;
    case "NEED_SHIPMENTS": return `${need}?tab=execute#envios`;
    case "SHIPMENT": return ref ? `/logistica/${ref.id}` : `${need}?tab=execute#envios`;
    case "NEED_DOCS": return `${need}?tab=execute#documentos`;
    case "DOC_REQUEST": return ref ? `/administracion/documentos/${ref.id}` : `${need}?tab=execute#documentos`;
    case "NEED_DISPATCH": return `${need}/despacho`;
    case "DISPATCH": return ref ? `/operaciones/despachos/${ref.id}#pasos` : `${need}/despacho`;
    case "BILLING": return `${need}/facturacion`;
    case "CLOSING": return `${need}/resultado#cierre-orden`;
    case "ORDER_CANCEL": return `${spo}#cancelada`;
    case "TREASURY": return ref ? `/administracion/pagos-proveedores/${ref.id}` : `${spo}#cancelada`;
  }
}
