"use server";

import { redirect } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canCancelOrder, canSettleCancel } from "@/lib/permissions";
import { refreshApp } from "@/lib/revalidate";
import { loadCancel } from "@/lib/order-cancels";
import { CANCEL_REASON, checkCancel, checkSettle, goodsMove, howText, openItems, type Item, type Resolved } from "@/lib/order-cancel";

// «Cancelar orden» (owner, 2026-12-17, part 4). The order is never deleted, and SOLU moves no money and no stock:
// it records the cancellation, stops new payments, and keeps on the order what has to be settled.

const txt = (fd: FormData, k: string, max = 300) => {
  const v = String(fd.get(k) ?? "").trim().slice(0, max);
  return v || null;
};
const back = (id: string, qs: string, hash: string): never => {
  refreshApp();
  redirect(`/compras/${id}?${qs}#${hash}`);
};
const what = (i: Item, cur: string) => (i.kind === "PAID" ? `pagado ${cur} ${i.amount}` : i.kind === "BANK" ? `pago enviado sin confirmar ${cur} ${i.amount}` : i.kind === "SHIPMENT" ? `envío ${i.ref?.code}` : i.kind === "GOODS" ? `${i.units} unidades en bodega` : "");

export async function cancelSpo(id: string, fd: FormData) {
  const user = await requireUser();
  const { spo, items, sig, closed } = await loadCancel(id);
  if (!canCancelOrder(user, spo.deal.ownerId)) back(id, "err=permiso-cancelar", "cancelar");
  const reason = txt(fd, "reason", 40);
  const note = txt(fd, "note", 300);
  const err = checkCancel({ released: !!spo.releasedAt, cancelled: !!spo.cancelledAt, closed, reason, note });
  if (err) back(id, `err=${err}`, err === "cancelar-ya" ? "cancelada" : "cancelar");
  // What the person saw before confirming must still be true: a payment confirmed or goods received meanwhile
  // change what has to be settled. The page shows it again.
  if (String(fd.get("seen") ?? "") !== sig) back(id, "err=cancelar-cambio", "cancelar");
  const now = new Date();
  const r = CANCEL_REASON[reason as keyof typeof CANCEL_REASON];
  const left = openItems(items).map((i) => what(i, spo.currency)).filter(Boolean);
  const done = await db.$transaction(async (tx) => {
    const n = await tx.supplierPO.updateMany({
      where: { id, cancelledAt: null },
      data: { cancelledAt: now, cancelledById: user.id, cancelledByName: user.name, cancelReason: reason, cancelNote: note, cancelSeen: items as unknown as Prisma.InputJsonValue },
    });
    if (!n.count) return false;
    await tx.purchaseRequirement.updateMany({ where: { supplierPoId: id, cancelledAt: null }, data: { cancelledAt: now, cancelReason: `Orden ${spo.code} cancelada: ${r.es}` } });
    await tx.activity.create({
      data: {
        type: "NOTE", userId: user.id, accountId: spo.deal.accountId, dealId: spo.deal.id, phase: "execute", source: "Compras",
        subject: `Orden al proveedor ${spo.code} cancelada: ${r.es}${note ? ` (${note})` : ""}${left.length ? `. Queda por resolver: ${left.join(", ")}` : ""}`.slice(0, 200),
      },
    });
    return true;
  });
  if (!done) back(id, "err=cancelar-ya", "cancelada");
  back(id, "ok=cancelada", "cancelada");
}

/** How one thing the cancelled order left behind was settled: a refund or a credit, the shipment, the stock. */
export async function settleCancel(id: string, fd: FormData) {
  const user = await requireUser();
  const { spo, items, resolved } = await loadCancel(id);
  if (!spo.cancelledAt) back(id, "err=no-cancelada", "orden");
  const key = txt(fd, "key", 80);
  const item = items.find((i) => i.key === key);
  if (item && !canSettleCancel(user, spo.deal.ownerId, item.kind)) back(id, "err=permiso-resolver", "cancelada");
  const how = txt(fd, "how", 40);
  const note = txt(fd, "note", 300);
  const err = checkSettle(item, how, note);
  if (err) back(id, `err=${err}`, `resolver-${(key ?? "").replace(/[^\w-]/g, "-")}`);
  const it = item!;
  const next: Resolved = { ...resolved, [it.key]: { how: how!, note, at: new Date().toISOString(), byName: user.name, ...(it.amount != null ? { amount: it.amount } : {}), ...(it.units != null ? { units: it.units } : {}) } };
  // The goods: the person's decision also changes this order's units still in the warehouse (none already delivered).
  const move = it.kind === "GOODS" ? goodsMove(how!) : null;
  await db.$transaction([
    db.supplierPO.update({ where: { id }, data: { cancelResolved: next as unknown as Prisma.InputJsonValue } }),
    ...(move ? [db.stockLot.updateMany({
      where: { outAt: null, receiptLine: { receipt: { supplierPoId: id } }, OR: move.from.map((s) => (s === "COMMITTED" ? { state: s, dealId: spo.deal.id } : { state: s })) },
      data: { state: move.to, dealId: null, stateNote: `Orden ${spo.code} cancelada: ${howText("GOODS", how!, true)}`.slice(0, 300), stateByName: user.name, stateAt: new Date() },
    })] : []),
    db.activity.create({
      data: {
        type: "NOTE", userId: user.id, accountId: spo.deal.accountId, dealId: spo.deal.id, phase: "execute", source: "Compras",
        subject: `Orden ${spo.code} cancelada · ${what(it, spo.currency)}: ${howText(it.kind, how!, true)}${note ? ` (${note})` : ""}`.slice(0, 200),
      },
    }),
  ]);
  back(id, "ok=resuelto", "cancelada");
}
