import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { bankDiscrepancies, paymentState } from "./domain";
import { money2 } from "./money";
import { cancelItems, impactSig, type CancelIn, type Item, type Resolved } from "./order-cancel";

// «Cancelar orden»: reading what a supplier order already has (payments, shipments, goods received) into the facts
// the rules in order-cancel.ts need. Nothing moves: this only reads.

type Supplier = Parameters<typeof bankDiscrepancies>[0];
type Pay = Parameters<typeof bankDiscrepancies>[1] & {
  id: string; amount: Prisma.Decimal | number; reason: string; requirementId: string | null;
  verifiedAt: Date | null; approvedAt: Date | null; executedAt: Date | null;
  executions: { state: "SENT" | "UNCERTAIN" | "CONFIRMED" | "FAILED" }[];
};
export type CancelSource = {
  supplier: Supplier;
  requirements?: { id: string; label: string }[];
  payments: Pay[];
  shipments: { id: string; code: string; receipt: string; deliveredAt?: Date | null; toCustomer?: boolean }[];
  receipts: { lines: { qtyReceived: number }[] }[];
};

export function cancelInOf(spo: CancelSource): CancelIn {
  const label = (p: Pay) => spo.requirements?.find((r) => r.id === p.requirementId)?.label ?? p.reason;
  return {
    payments: spo.payments.map((p) => ({
      id: p.id, label: label(p), amount: money2(p.amount),
      state: paymentState({ ...p, discrepancies: bankDiscrepancies(spo.supplier, p).length, executions: p.executions }),
    })),
    shipments: spo.shipments.map((s) => ({ id: s.id, code: s.code, open: s.receipt !== "CONFIRMED", delivered: !!s.deliveredAt, toCustomer: !!s.toCustomer })),
    unitsReceived: spo.receipts.reduce((n, r) => n + r.lines.reduce((a, l) => a + l.qtyReceived, 0), 0),
  };
}

export const resolvedOf = (v: Prisma.JsonValue | null | undefined): Resolved => (v && typeof v === "object" && !Array.isArray(v) ? (v as unknown as Resolved) : {});

export const cancelInclude = {
  supplier: true,
  requirements: { select: { id: true, label: true } },
  payments: { orderBy: { createdAt: "asc" }, include: { executions: true } },
  shipments: { orderBy: { createdAt: "asc" }, select: { id: true, code: true, receipt: true, deliveredAt: true, toCustomer: true } },
  receipts: { select: { lines: { select: { qtyReceived: true } } } },
  deal: { select: { id: true, code: true, ownerId: true, accountId: true, orderClosings: { where: { reopenedAt: null }, take: 1, select: { id: true } } } },
} satisfies Prisma.SupplierPOInclude;

/** One order: what it has, what is left to settle, and the signature of what the person saw before confirming. */
export async function loadCancel(id: string) {
  const spo = await db.supplierPO.findUniqueOrThrow({ where: { id }, include: cancelInclude });
  const resolved = resolvedOf(spo.cancelResolved);
  const items: Item[] = cancelItems(cancelInOf(spo), resolved);
  return { spo, items, resolved, sig: impactSig(items), closed: spo.deal.orderClosings.length > 0 };
}
