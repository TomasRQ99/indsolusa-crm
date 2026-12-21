// Closing an order (owner, 2026-12-17): once the goods are delivered and invoiced, one summary is reviewed and
// «Guardar y cerrar» is pressed. Everything in the summary is read from the records, so nothing is typed twice.
// This file decides what each delivery shows and what is still missing. Pure rules: no database.
// Closing the order is not closing the Need, which waits for the customer's result.
import { dianAcks, type Ack } from "./cash-rules";

type Txt = { es: string; en: string };

// ---------- Type of dispatch ----------

export type DispatchGroup = "OWN" | "CARRIER" | "PICKUP" | "DIRECT" | "NONE";
export const DISPATCH_GROUPS: Record<DispatchGroup, Txt> = {
  OWN: { es: "Logística propia", en: "Our own logistics" },
  CARRIER: { es: "Transportadora", en: "Carrier" },
  PICKUP: { es: "El cliente recoge", en: "Customer pickup" },
  DIRECT: { es: "Directo del proveedor", en: "Direct from the supplier" },
  NONE: { es: "Entrega registrada sin orden de despacho", en: "Delivery recorded without a dispatch order" },
};
const GROUP_OF: Record<string, DispatchGroup> = { MESSENGER: "OWN", VEHICLE: "OWN", NATIONAL_CARRIER: "CARRIER", CARRIER_GATEWAY: "CARRIER", CUSTOMER_PICKUP: "PICKUP", DIRECT_SHIP: "DIRECT" };
/** From DispatchOrder.resourceKind. A delivery born from a supplier's shipment to the customer is "direct"; one
 *  typed by hand, with no dispatch order behind it, has no type on record. */
export const groupOf = (resourceKind: string | null | undefined, fromShipment = false): DispatchGroup =>
  (resourceKind ? GROUP_OF[resourceKind] : undefined) ?? (fromShipment ? "DIRECT" : "NONE");
/** An outbound tracking number exists only when someone else carries the goods to the customer. */
export const asksOutbound = (g: DispatchGroup) => g === "CARRIER" || g === "DIRECT";

// ---------- What goes in ----------

export type Step = { kind: string; at: Date; createdAt: Date; reason?: string | null };
/** `href`: the record where the number is typed and corrected. */
export type Track = { carrier: string | null; number: string; href?: string };
/** Where a missing number is typed: a dispatch order, a shipment or a supplier order. */
export type Target = { kind: "DISPATCH" | "SHIPMENT" | "SPO"; id: string; code: string };
export type Purchase = {
  id: string; code: string; supplier: string;
  /** Bought in the company's own country: there is no inbound tracking number to ask for. */
  local: boolean;
  /** Numbers on record for the way in: its shipments to us, or the order itself. */
  tracks: Track[];
  fill: Target;
};
export type ClosingInvoice = { id: string; number: string; issuedAt: Date; /** Legal invoice issued outside SOLU (DIAN). */ dian: boolean; steps: Step[] };
export type ClosingDelivery = {
  id: string; code: string; deliveredAt: Date; receivedBy: string | null; units: number;
  invoice: ClosingInvoice | null;
  /** The invoice accounting prepared before the delivery, when it is not recorded yet. */
  prepared: { number: string; date: Date | null } | null;
  dispatch: { id: string; code: string; resourceKind: string; resourceName: string | null; tracking: string | null; dispatchedAt: Date | null } | null;
  /** The supplier's shipment that went straight to the customer and created this delivery. */
  direct: { id: string; code: string; carrier: string; tracking: string | null; leftAt: Date | null } | null;
  /** When Sales issued the dispatch instruction this delivery followed. */
  instructionAt: Date | null;
  /** The purchases these goods came from. */
  purchaseIds: string[];
};
export type ClosingIn = {
  /** "No longer relevant": what is left will not be delivered. */
  unitsWaived: boolean;
  items: { id: string; label: string; ordered: number; delivered: number }[];
  deliveries: ClosingDelivery[];
  /** Dispatch orders on their way: not cancelled, not delivered yet. */
  openDispatches: { id: string; code: string; dispatchedAt: Date | null }[];
  purchases: Purchase[];
  /** Invoices of the Need tied to no delivery. */
  otherInvoices: ClosingInvoice[];
};

// ---------- What comes out ----------

export type GapKind = "NO_DELIVERY" | "UNITS" | "INVOICE" | "REJECTED" | "RECEIVER" | "OUT_TRACKING" | "IN_TRACKING" | "ACK";
/** `hard`: the order cannot close without it. The others can be left out by writing why. */
export const HARD: Record<GapKind, boolean> = { NO_DELIVERY: true, UNITS: true, INVOICE: true, REJECTED: true, RECEIVER: false, OUT_TRACKING: false, IN_TRACKING: false, ACK: false };
export type Gap = {
  key: string; kind: GapKind; hard: boolean;
  /** The code people know it by: REM-…, the invoice number, the supplier order. */
  ref: string;
  deliveryId?: string; invoiceId?: string; purchaseId?: string;
  ack?: Ack; target?: Target;
  /** UNITS: what is left, and the dispatch orders already carrying it. */
  pending?: { label: string; qty: number }[]; orders?: { id: string; code: string; dispatched: boolean }[];
  /** INVOICE: the number accounting already prepared. REJECTED: the customer's reason. IN/OUT_TRACKING: who carries. */
  note?: string | null;
};
export type Acks = ReturnType<typeof dianAcks>;
export type Inbound =
  | { state: "DIRECT" }                                   // it never came to us
  | { state: "NONE" }                                     // nothing was bought for it
  | { state: "PURCHASES"; purchases: (Purchase & { asked: boolean })[] };
export type Row = {
  delivery: ClosingDelivery;
  group: DispatchGroup;
  carrier: string | null;
  dispatchedAt: Date | null;
  outbound: { asked: boolean; number: string | null };
  inbound: Inbound;
  /** Only for a legal invoice issued outside SOLU. */
  acks: Acks | null;
  gaps: Gap[];
};
export type Closing = {
  rows: Row[];
  others: { invoice: ClosingInvoice; acks: Acks | null; gaps: Gap[] }[];
  gaps: Gap[]; hard: Gap[]; soft: Gap[];
  /** Nothing hard is missing: it can close (writing why, if something soft is). */
  canClose: boolean;
  /** The official closing date (owner, 2026-12-17): the day of the last delivery. */
  closingDate: Date | null;
};

function invoiceGaps(inv: ClosingInvoice, deliveryId?: string): { acks: Acks | null; gaps: Gap[] } {
  if (!inv.dian) return { acks: null, gaps: [] };
  const acks = dianAcks(inv.steps);
  if (acks.rejected) return { acks, gaps: [{ key: `rej:${inv.id}`, kind: "REJECTED", hard: true, ref: inv.number, invoiceId: inv.id, deliveryId, note: acks.rejected.reason }] };
  return { acks, gaps: acks.missing.map((ack) => ({ key: `ack:${inv.id}:${ack}`, kind: "ACK" as const, hard: false, ref: inv.number, invoiceId: inv.id, deliveryId, ack })) };
}

export function closingOf(x: ClosingIn): Closing {
  const gaps: Gap[] = [];
  const seen = new Set<string>();
  const add = (g: Gap, into?: Gap[]) => { if (seen.has(g.key)) return; seen.add(g.key); gaps.push(g); into?.push(g); };

  if (!x.deliveries.length) add({ key: "none", kind: "NO_DELIVERY", hard: true, ref: "" });
  else if (!x.unitsWaived) {
    const pending = x.items.filter((it) => it.delivered < it.ordered).map((it) => ({ label: it.label, qty: it.ordered - it.delivered }));
    if (pending.length) add({ key: "units", kind: "UNITS", hard: true, ref: "", pending, orders: x.openDispatches.map((o) => ({ id: o.id, code: o.code, dispatched: !!o.dispatchedAt })) });
  }

  const rows: Row[] = x.deliveries.map((d) => {
    const mine: Gap[] = [];
    const group = groupOf(d.dispatch?.resourceKind, !!d.direct);
    const carrier = d.dispatch?.resourceName ?? d.direct?.carrier ?? null;
    const outNumber = (d.dispatch?.tracking ?? d.direct?.tracking ?? "").trim() || null;
    const outTarget: Target | null = d.dispatch ? { kind: "DISPATCH", id: d.dispatch.id, code: d.dispatch.code } : d.direct ? { kind: "SHIPMENT", id: d.direct.id, code: d.direct.code } : null;

    if (!d.invoice) add({ key: `inv:${d.id}`, kind: "INVOICE", hard: true, ref: d.code, deliveryId: d.id, note: d.prepared?.number ?? null }, mine);
    const iv = d.invoice ? invoiceGaps(d.invoice, d.id) : { acks: null, gaps: [] };
    for (const g of iv.gaps) add(g, mine);
    if (!d.receivedBy?.trim()) add({ key: `rcv:${d.id}`, kind: "RECEIVER", hard: false, ref: d.code, deliveryId: d.id }, mine);
    if (asksOutbound(group) && !outNumber && outTarget) add({ key: `out:${d.id}`, kind: "OUT_TRACKING", hard: false, ref: d.code, deliveryId: d.id, target: outTarget, note: carrier }, mine);

    let inbound: Inbound;
    if (group === "DIRECT") inbound = { state: "DIRECT" };
    else {
      const ps = x.purchases.filter((p) => d.purchaseIds.includes(p.id)).map((p) => ({ ...p, asked: !p.local && p.tracks.length === 0 }));
      inbound = ps.length ? { state: "PURCHASES", purchases: ps } : { state: "NONE" };
      for (const p of ps) if (p.asked) add({ key: `in:${p.id}`, kind: "IN_TRACKING", hard: false, ref: p.code, deliveryId: d.id, purchaseId: p.id, target: p.fill, note: p.supplier }, mine);
    }
    return { delivery: d, group, carrier, dispatchedAt: d.dispatch?.dispatchedAt ?? d.direct?.leftAt ?? null, outbound: { asked: asksOutbound(group), number: outNumber }, inbound, acks: iv.acks, gaps: mine };
  });

  const others = x.otherInvoices.map((invoice) => { const iv = invoiceGaps(invoice); const mine: Gap[] = []; for (const g of iv.gaps) add(g, mine); return { invoice, acks: iv.acks, gaps: mine }; });
  const hard = gaps.filter((g) => g.hard), soft = gaps.filter((g) => !g.hard);
  const closingDate = x.deliveries.reduce<Date | null>((m, d) => (!m || d.deliveredAt > m ? d.deliveredAt : m), null);
  return { rows, others, gaps, hard, soft, canClose: hard.length === 0, closingDate };
}

/** What is kept with the closing: the summary as it was reviewed. Dates as YYYY-MM-DD. */
export function snapshotOf(c: Closing) {
  const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
  return c.rows.map((r) => ({
    delivery: r.delivery.code, units: r.delivery.units, deliveredAt: day(r.delivery.deliveredAt), receivedBy: r.delivery.receivedBy,
    invoice: r.delivery.invoice?.number ?? null, invoiceDate: day(r.delivery.invoice?.issuedAt),
    dispatchType: r.group, dispatch: r.delivery.dispatch?.code ?? r.delivery.direct?.code ?? null, carrier: r.carrier,
    instructionAt: day(r.delivery.instructionAt), dispatchedAt: day(r.dispatchedAt),
    outbound: r.outbound.number, inbound: r.inbound.state === "PURCHASES" ? r.inbound.purchases.flatMap((p) => p.tracks.map((t) => t.number)) : [],
    acks: r.acks ? { received: day(r.acks.dates.RECEIVED), goods: day(r.acks.dates.GOODS_RECEIVED), accepted: day(r.acks.dates.ACCEPTED) } : null,
  }));
}

/** Purchases behind a delivery: the supplier orders that name one of its products. An order with no lines, or a
 *  delivery nothing matches, takes them all: better one number too many on screen than one missing. */
export function purchasesFor(delivered: { code: string | null; description: string }[], purchases: { id: string; lines: { code: string | null; description: string }[] }[]) {
  const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
  const hit = purchases.filter((p) => p.lines.length === 0 || p.lines.some((l) => delivered.some((it) => (norm(l.code) && norm(l.code) === norm(it.code)) || norm(l.description) === norm(it.description))));
  return (hit.length ? hit : purchases).map((p) => p.id);
}
