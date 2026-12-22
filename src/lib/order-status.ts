// Every supplier order and its status in one list (owner, 2026-12-21; Dayanna's favourite part of the SOLU they use
// today). The status is worked out from the records and never chosen by hand: this file is that rule, and the one
// next step the order needs. Pure rules, no database: the loader is order-statuses.ts and the list is /compras.
//
// An order shows where its least advanced goods are. When part was already delivered and the rest is behind, it
// shows the rest, marked "partial". Steps after the warehouse (documents, dispatch, delivery, closing) belong to the
// Need; the loader passes only those that carry this order's products.

type Txt = { es: string; en: string };

export const STATUSES = ["DRAFT", "RELEASED", "SENT", "PAID", "IN_TRANSIT", "IN_WAREHOUSE", "DOCS_REQUESTED", "DOCS_READY", "DISPATCHED", "DELIVERED", "CLOSED", "CANCELLED"] as const;
export type OrderStatus = (typeof STATUSES)[number];
/** `sig`: the badge's colour family; each status also has its own dot colour in the style sheet (.ost). */
export const STATUS: Record<OrderStatus, Txt & { sig: "dash" | "wait" | "info" | "attn" | "ok" | "risk" }> = {
  DRAFT: { es: "Borrador", en: "Draft", sig: "dash" },
  RELEASED: { es: "Liberada", en: "Released", sig: "wait" },
  SENT: { es: "Enviada", en: "Sent", sig: "wait" },
  PAID: { es: "Pagada", en: "Paid", sig: "info" },
  IN_TRANSIT: { es: "En tránsito", en: "In transit", sig: "info" },
  IN_WAREHOUSE: { es: "En bodega", en: "In the warehouse", sig: "info" },
  DOCS_REQUESTED: { es: "Documentos pedidos", en: "Documents requested", sig: "attn" },
  DOCS_READY: { es: "Documentos listos", en: "Documents ready", sig: "info" },
  DISPATCHED: { es: "Despachada", en: "Dispatched", sig: "info" },
  DELIVERED: { es: "Entregada", en: "Delivered", sig: "ok" },
  CLOSED: { es: "Cerrada", en: "Closed", sig: "ok" },
  CANCELLED: { es: "Cancelada", en: "Cancelled", sig: "risk" },
};
/** Still moving: everything but closed and cancelled. The list opens on these. */
/** In «Abiertas»: everything but closed orders, and cancelled ones once nothing is left to settle. */
export const isOpen = (s: { status: OrderStatus; next: unknown }) => (s.status === "CANCELLED" ? !!s.next : s.status !== "CLOSED");

// ---------- What goes in ----------

export type Ref = { id: string; code: string };
/** A payment milestone of the supplier's terms. `dueBy` after the order's ship-by date: paid on credit, later. */
export type Milestone = { label: string; paid: boolean; stopped: boolean; dueBy: Date | null };
export type StatusIn = {
  now: Date;
  /** «Cancelar orden»: the order was cancelled. It stays in the list as cancelled, with its history. */
  cancelledAt: Date | null;
  /** What the cancelled order still leaves to settle, the first in order (lib/order-cancel.ts → firstOpen). */
  cancelOpen: { kind: "BANK" | "PAID" | "SHIPMENT" | "GOODS"; ref?: Ref | null } | null;
  /** A purchase for stock: no customer, it ends in the warehouse. */
  stock: boolean;
  /** Bought in the selling company's own country: it may arrive with no shipment on record. */
  local: boolean;
  createdAt: Date;
  releasedAt: Date | null;
  sentAt: Date | null;
  confirmedAt: Date | null;
  shipBy: Date | null;
  milestones: Milestone[];
  /** The first payment confirmed by the bank (approved or sent is not paid). */
  firstPaidAt: Date | null;
  /** The supplier dispatched: the order's own date, or its first shipment's. */
  shippedAt: Date | null;
  /** The shipment that is on its way, to us or straight to the customer. */
  shipment: (Ref & { direct: boolean; carrierDeliveredAt: Date | null }) | null;
  /** Something arrived at our warehouse, but not everything. */
  partReceivedAt: Date | null;
  /** Everything arrived at our warehouse. */
  receivedAt: Date | null;
  /** Documents from accounting for the goods not yet delivered. */
  docs: { state: "NONE" | "OPEN" | "RETURNED" | "READY"; since: Date | null; ref: Ref | null };
  /** Dispatch orders carrying the goods not yet delivered. */
  dispatch: { state: "NONE" | "PLANNED" | "LEFT"; since: Date | null; ref: Ref | null };
  /** This order's products at the customer. `since`: the last delivery. */
  delivered: { state: "NONE" | "PARTIAL" | "FULL"; since: Date | null };
  /** Every delivery of these products has its invoice. */
  invoiced: boolean;
  /** The Need's order closing in force. */
  closedAt: Date | null;
};

// ---------- What comes out ----------

/** Where the next step is done. The page turns it into a link with the order's, the Need's or the ref's id. */
export type Place = "ORDER" | "ORDER_FACTS" | "ORDER_CONFIRM" | "ORDER_PAY" | "ORDER_RECEIPT" | "NEED_SHIPMENTS" | "SHIPMENT" | "NEED_DOCS" | "DOC_REQUEST" | "NEED_DISPATCH" | "DISPATCH" | "BILLING" | "CLOSING" | "ORDER_CANCEL" | "TREASURY";
export type NextKey = "RELEASE" | "SEND" | "CONFIRM" | "PAY" | "SHIP" | "RECEIVE_WHEN" | "FOLLOW" | "RECEIVE" | "RECEIVE_REST" | "CUSTOMER_RECEIPT" | "DOCS_OR_DISPATCH" | "DOCS_WAIT" | "DOCS_ANSWER" | "DISPATCH_NEW" | "DISPATCH_GO" | "DELIVER" | "INVOICE" | "CLOSE" | "RESOLVE_BANK" | "RESOLVE_PAID" | "RESOLVE_SHIPMENT" | "RESOLVE_GOODS";
export type Next = { key: NextKey; place: Place; ref?: Ref | null; label?: string };
export type StatusOut = {
  status: OrderStatus;
  /** Since when it is in this status. */
  since: Date;
  /** Part of it is already further on (delivered, or received). */
  partial: boolean;
  /** Null when nothing is pending: closed, cancelled, or a stock purchase already in the warehouse. */
  next: Next | null;
  /** A payment that needs a person, whatever the goods are doing. */
  alert: { kind: "STOPPED" | "LATE"; label: string } | null;
};

/** The next step in words. `{ref}` is the code of the record it points to; `{label}`, the payment milestone. */
export const NEXT: Record<NextKey, Txt> = {
  RELEASE: { es: "Liberar la orden", en: "Release the order" },
  SEND: { es: "Enviarla al proveedor y registrarlo", en: "Send it to the supplier and record it" },
  CONFIRM: { es: "Registrar la confirmación del proveedor", en: "Record the supplier's confirmation" },
  PAY: { es: "Pagar «{label}»", en: "Pay “{label}”" },
  SHIP: { es: "Registrar el envío del proveedor, con su guía", en: "Record the supplier's shipment, with its tracking number" },
  RECEIVE_WHEN: { es: "Recibirla en bodega cuando llegue", en: "Receive it at the warehouse when it arrives" },
  FOLLOW: { es: "Seguir el envío {ref}", en: "Follow shipment {ref}" },
  RECEIVE: { es: "El transportista la entregó: recibirla en bodega", en: "The carrier delivered it: receive it at the warehouse" },
  RECEIVE_REST: { es: "Recibir en bodega lo que falta", en: "Receive what is missing at the warehouse" },
  CUSTOMER_RECEIPT: { es: "Confirmar que el cliente recibió el envío {ref}", en: "Confirm the customer received shipment {ref}" },
  DOCS_OR_DISPATCH: { es: "Pedir los documentos a contabilidad o crear el despacho", en: "Request the documents from accounting or create the dispatch" },
  DOCS_WAIT: { es: "Contabilidad prepara {ref}", en: "Accounting is preparing {ref}" },
  DOCS_ANSWER: { es: "Responder la pregunta de contabilidad ({ref})", en: "Answer accounting's question ({ref})" },
  DISPATCH_NEW: { es: "Crear el despacho", en: "Create the dispatch" },
  DISPATCH_GO: { es: "Despachar {ref}", en: "Dispatch {ref}" },
  DELIVER: { es: "Registrar la entrega de {ref}", en: "Record the delivery of {ref}" },
  INVOICE: { es: "Registrar la factura de la entrega", en: "Record the delivery's invoice" },
  CLOSE: { es: "Cerrar la orden", en: "Close the order" },
  // A cancelled order: what it left behind, until a person records how it was settled.
  RESOLVE_BANK: { es: "Tesorería registra la respuesta del banco («{label}»)", en: "Treasury records the bank's answer (“{label}”)" },
  RESOLVE_PAID: { es: "Resolver lo pagado: reembolso o crédito a favor", en: "Settle what was paid: refund or credit" },
  RESOLVE_SHIPMENT: { es: "Resolver el envío {ref}", en: "Settle shipment {ref}" },
  RESOLVE_GOODS: { es: "Decidir qué pasa con lo que llegó a bodega", en: "Decide what happens to the goods in the warehouse" },
};
export const nextText = (n: Next, es: boolean) => (es ? NEXT[n.key].es : NEXT[n.key].en).replace("{ref}", n.ref?.code ?? "").replace("{label}", n.label ?? "");

/** A milestone to pay before the goods leave: due on or before the ship-by day (the hour does not count), or with no date to tell. */
const dayOf = (d: Date) => Math.floor(d.getTime() / 864e5);
const beforeShipping = (m: Milestone, shipBy: Date | null) => !m.dueBy || !shipBy || dayOf(m.dueBy) <= dayOf(shipBy);

export function orderStatus(x: StatusIn): StatusOut {
  const stopped = x.milestones.find((m) => m.stopped);
  const late = x.milestones.find((m) => !m.paid && m.dueBy && m.dueBy < x.now);
  const alert = x.cancelledAt || x.closedAt ? null : stopped ? { kind: "STOPPED" as const, label: stopped.label } : late ? { kind: "LATE" as const, label: late.label } : null;
  const out = (status: OrderStatus, since: Date | null, next: Next | null, partial = false): StatusOut => ({ status, since: since ?? x.createdAt, partial, next, alert });

  if (x.cancelledAt) {
    const c = x.cancelOpen;
    const next: Next | null = !c ? null
      : c.kind === "BANK" ? { key: "RESOLVE_BANK", place: "TREASURY", ref: c.ref, label: c.ref?.code }
      : c.kind === "PAID" ? { key: "RESOLVE_PAID", place: "ORDER_CANCEL" }
      : c.kind === "SHIPMENT" ? { key: "RESOLVE_SHIPMENT", place: "ORDER_CANCEL", ref: c.ref }
      : { key: "RESOLVE_GOODS", place: "ORDER_CANCEL" };
    return out("CANCELLED", x.cancelledAt, next);
  }
  if (x.closedAt) return out("CLOSED", x.closedAt, null);
  if (x.delivered.state === "FULL") return out("DELIVERED", x.delivered.since, x.invoiced ? { key: "CLOSE", place: "CLOSING" } : { key: "INVOICE", place: "BILLING" });

  // From here on, the goods not yet delivered.
  const partial = x.delivered.state === "PARTIAL";
  if (x.dispatch.state === "LEFT") return out("DISPATCHED", x.dispatch.since, { key: "DELIVER", place: "DISPATCH", ref: x.dispatch.ref }, partial);
  const home = !!x.receivedAt || partial;
  if (home) {
    const go: Next = x.dispatch.state === "PLANNED" ? { key: "DISPATCH_GO", place: "DISPATCH", ref: x.dispatch.ref } : { key: "DISPATCH_NEW", place: "NEED_DISPATCH" };
    if (x.docs.state === "READY") return out("DOCS_READY", x.docs.since, go, partial);
    if (x.docs.state === "OPEN") return out("DOCS_REQUESTED", x.docs.since, { key: "DOCS_WAIT", place: "DOC_REQUEST", ref: x.docs.ref }, partial);
    if (x.docs.state === "RETURNED") return out("DOCS_REQUESTED", x.docs.since, { key: "DOCS_ANSWER", place: "NEED_DOCS", ref: x.docs.ref }, partial);
    if (x.stock) return out("IN_WAREHOUSE", x.receivedAt, null, partial);
    return out("IN_WAREHOUSE", x.receivedAt ?? x.delivered.since, x.dispatch.state === "PLANNED" ? go : { key: "DOCS_OR_DISPATCH", place: "NEED_DISPATCH" }, partial);
  }
  if (x.partReceivedAt) return out("IN_TRANSIT", x.shippedAt ?? x.partReceivedAt, { key: "RECEIVE_REST", place: "ORDER_RECEIPT" }, true);
  if (x.shippedAt || x.shipment) {
    const s = x.shipment;
    const next: Next = s?.direct ? { key: "CUSTOMER_RECEIPT", place: "SHIPMENT", ref: s }
      : s?.carrierDeliveredAt ? { key: "RECEIVE", place: "ORDER_RECEIPT" }
      : s ? { key: "FOLLOW", place: "SHIPMENT", ref: s }
      : { key: "RECEIVE_WHEN", place: "ORDER_RECEIPT" };
    return out("IN_TRANSIT", x.shippedAt, next);
  }
  if (!x.releasedAt) return out("DRAFT", x.createdAt, { key: "RELEASE", place: "ORDER" });

  const status: OrderStatus = x.firstPaidAt ? "PAID" : x.sentAt ? "SENT" : "RELEASED";
  const since = status === "PAID" ? x.firstPaidAt : status === "SENT" ? x.sentAt : x.releasedAt;
  const toPay = x.milestones.find((m) => !m.paid && beforeShipping(m, x.shipBy));
  const next: Next = !x.sentAt ? { key: "SEND", place: "ORDER_FACTS" }
    : !x.confirmedAt ? { key: "CONFIRM", place: "ORDER_CONFIRM" }
    : toPay ? { key: "PAY", place: "ORDER_PAY", label: toPay.label }
    : x.local ? { key: "RECEIVE_WHEN", place: "ORDER_RECEIPT" }
    : { key: "SHIP", place: "NEED_SHIPMENTS" };
  return out(status, since, next);
}

/** Counts per status, in the order of the list. */
export function countByStatus(rows: { status: OrderStatus }[]) {
  const n = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<OrderStatus, number>;
  for (const r of rows) n[r.status]++;
  return n;
}

/** Search words in any order, accents and case ignored. */
export const normSearch = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
export const matchesSearch = (q: string, hay: (string | null | undefined)[]) => {
  const words = normSearch(q).split(" ").filter(Boolean);
  if (!words.length) return true;
  const text = normSearch(hay.filter(Boolean).join(" "));
  return words.every((w) => text.includes(w));
};

/** The Need's products this supplier order buys: matched by code, else by description. An order whose lines match
 *  nothing is taken as buying them all (better counted than lost). */
export function itemsOfOrder<T extends { code: string | null; description: string }>(lines: { code: string | null; description: string }[], items: T[]): T[] {
  const n = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
  const hit = items.filter((it) => lines.some((l) => (n(l.code) && n(l.code) === n(it.code)) || (n(l.description) && n(l.description) === n(it.description))));
  return hit.length ? hit : items;
}
