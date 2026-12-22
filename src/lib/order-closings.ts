import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { cleanCountry } from "./customer-fields";
import { sellerOf } from "./sellers";
import { closingOf, purchasesFor, type ClosingIn, type ClosingInvoice, type Purchase } from "./order-closing";

// Closing an order: reading the records of one Need into the summary. The rules are in order-closing.ts; the steps
// people take, in deals/[id]/resultado/cierre-actions.ts.

const steps = { select: { kind: true, at: true, createdAt: true, reason: true } } as const;
const closingSelect = {
  id: true, code: true, title: true, ownerId: true, accountId: true, sellerKey: true, resultState: true,
  items: { orderBy: { id: "asc" }, select: { id: true, qty: true, code: true, description: true } },
  deliveries: {
    orderBy: [{ deliveredAt: "asc" }, { createdAt: "asc" }],
    select: {
      id: true, code: true, deliveredAt: true, receivedByName: true,
      lines: { select: { dealItemId: true, qty: true } },
      invoice: { select: { id: true, number: true, issuedAt: true, external: true, steps } },
      dispatchOrder: { select: { id: true, code: true, resourceKind: true, resourceName: true, tracking: true, dispatchedAt: true, instructionId: true } },
      shipment: { select: { id: true, code: true, carrierName: true, tracking: true, pickedUpAt: true } },
      docRequests: { where: { state: { not: "CANCELLED" }, invoiceNumber: { not: null } }, orderBy: { requestedAt: "desc" }, take: 1, select: { invoiceNumber: true, invoiceDate: true } },
    },
  },
  dispatchOrders: { where: { cancelledAt: null, deliveredAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, code: true, dispatchedAt: true } },
  dispatches: { orderBy: { issuedAt: "asc" }, select: { id: true, issuedAt: true, supersededAt: true } },
  supplierPos: {
    where: { cancelledAt: null },
    orderBy: { createdAt: "asc" },
    select: {
      id: true, code: true, tracking: true, carrierName: true, supplier: { select: { name: true, country: true } }, lines: { select: { code: true, description: true } },
      shipments: { orderBy: { createdAt: "asc" }, select: { id: true, code: true, carrierName: true, tracking: true, toCustomer: true, international: true } },
    },
  },
  invoices: { where: { deliveryId: null }, orderBy: { issuedAt: "asc" }, select: { id: true, number: true, issuedAt: true, external: true, steps } },
  orderClosings: { orderBy: { closedAt: "desc" } },
} satisfies Prisma.DealSelect;

type Db = Prisma.TransactionClient | typeof db;

/** Everything the summary shows for one Need, the closing in force (if any) and the earlier ones. */
export async function loadClosing(dealId: string, tx: Db = db) {
  const d = await tx.deal.findUnique({ where: { id: dealId }, select: closingSelect });
  if (!d) return null;
  const seller = await sellerOf(d.sellerKey);
  const home = cleanCountry(seller.country);
  const dian = seller.invoiceMode === "EXTERNAL";
  const inv = (x: { id: string; number: string; issuedAt: Date; external: boolean; steps: ClosingInvoice["steps"] }): ClosingInvoice => ({ id: x.id, number: x.number, issuedAt: x.issuedAt, dian: dian || x.external, steps: x.steps });
  const itemOf = new Map(d.items.map((it) => [it.id, it]));
  const delivered = (id: string) => d.deliveries.reduce((n, x) => n + x.lines.filter((l) => l.dealItemId === id).reduce((a, l) => a + l.qty, 0), 0);

  const purchases: Purchase[] = d.supplierPos.map((p) => {
    // A shipment that went straight to the customer is the way out, not the way in.
    const inbound = p.shipments.filter((s) => !s.toCustomer);
    const tracks = [
      ...inbound.filter((s) => s.tracking?.trim()).map((s) => ({ carrier: s.carrierName, number: s.tracking!.trim(), href: `/logistica/${s.id}#guia` })),
      // Typed with the carrier's ETA, on the Need's Execute tab.
      ...(p.tracking?.trim() ? [{ carrier: p.carrierName, number: p.tracking.trim(), href: `/deals/${dealId}?tab=execute` }] : []),
    ].filter((t, n, all) => all.findIndex((o) => o.number === t.number) === n);
    const from = cleanCountry(p.supplier.country);
    const local = from && home ? from === home : inbound.length > 0 && inbound.every((s) => !s.international);
    const blank = inbound.find((s) => !s.tracking?.trim());
    return { id: p.id, code: p.code, supplier: p.supplier.name, local, tracks, fill: blank ? { kind: "SHIPMENT", id: blank.id, code: blank.code } : { kind: "SPO", id: p.id, code: p.code } };
  });
  const latestInstruction = d.dispatches.filter((x) => !x.supersededAt).at(-1) ?? d.dispatches.at(-1) ?? null;

  const input: ClosingIn = {
    unitsWaived: d.resultState === "NO_LONGER_RELEVANT",
    items: d.items.map((it) => ({ id: it.id, label: it.code ?? it.description, ordered: it.qty, delivered: delivered(it.id) })),
    deliveries: d.deliveries.map((x) => ({
      id: x.id, code: x.code, deliveredAt: x.deliveredAt, receivedBy: x.receivedByName, units: x.lines.reduce((a, l) => a + l.qty, 0),
      invoice: x.invoice ? inv(x.invoice) : null,
      prepared: !x.invoice && x.docRequests[0]?.invoiceNumber ? { number: x.docRequests[0].invoiceNumber, date: x.docRequests[0].invoiceDate } : null,
      dispatch: x.dispatchOrder,
      direct: x.shipment ? { id: x.shipment.id, code: x.shipment.code, carrier: x.shipment.carrierName, tracking: x.shipment.tracking, leftAt: x.shipment.pickedUpAt } : null,
      instructionAt: (x.dispatchOrder?.instructionId ? d.dispatches.find((n) => n.id === x.dispatchOrder!.instructionId) : x.shipment ? null : latestInstruction)?.issuedAt ?? null,
      purchaseIds: purchasesFor(x.lines.map((l) => itemOf.get(l.dealItemId)).filter((it): it is NonNullable<typeof it> => !!it), d.supplierPos),
    })),
    openDispatches: d.dispatchOrders,
    purchases,
    otherInvoices: d.invoices.map(inv),
  };
  return { deal: d, seller, dian, input, view: closingOf(input), current: d.orderClosings.find((c) => !c.reopenedAt) ?? null, past: d.orderClosings.filter((c) => c.reopenedAt) };
}
export type LoadedClosing = NonNullable<Awaited<ReturnType<typeof loadClosing>>>;

/** Is the order of this Need closed right now? For lists. */
export const orderClosedWhere = { orderClosings: { some: { reopenedAt: null } } } satisfies Prisma.DealWhereInput;
