"use server";

// Closing an order (owner, 2026-12-17): «Guardar y cerrar», reopening with a reason, and filling in a detail the
// summary found missing. Every missing detail is saved in its own record (the delivery, the dispatch order, the
// shipment, the supplier order, the invoice), never in the summary. The rules are in lib/order-closing.ts.
import { redirect } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canCloseOrder, canEditMoney, canEditOps } from "@/lib/permissions";
import { refreshApp } from "@/lib/revalidate";
import { addDays, today } from "@/lib/domain";
import { makeI18n } from "@/lib/i18n";
import { snapshotOf } from "@/lib/order-closing";
import { loadClosing } from "@/lib/order-closings";

const txt = (fd: FormData, k: string, max = 300) => { const v = String(fd.get(k) ?? "").replace(/\s+/g, " ").trim().slice(0, max); return v || null; };
const day = (fd: FormData, k: string) => { const v = String(fd.get(k) ?? ""); return /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : null; };
const back = (dealId: string, code: string): never => { refreshApp(); redirect(`/deals/${dealId}/resultado?orden=${code}#cierre-orden`); };

/** «Guardar y cerrar». Who and when are recorded; the closing date is the day of the last delivery. */
export async function closeOrder(dealId: string, fd: FormData) {
  const user = await requireUser();
  const i = makeI18n(user.lang);
  const seen = await loadClosing(dealId);
  if (!seen) redirect("/deals");
  if (!canCloseOrder(user, seen!.deal.ownerId)) back(dealId, "e-permiso");
  const reason = txt(fd, "reason", 500);
  const out = await db.$transaction(async (tx) => {
    // One closing at a time for a Need: a second person pressing the button waits here and finds it closed.
    await tx.$queryRaw`SELECT id FROM "Deal" WHERE id = ${dealId} FOR UPDATE`;
    const c = await loadClosing(dealId, tx);
    if (!c) return "e-falta";
    if (c.current) return "ya-cerrada";
    if (!c.view.canClose || !c.view.closingDate) return "e-falta";
    if (c.view.soft.length && !reason) return "e-motivo";
    const left = c.view.soft.length ? reason : null;
    await tx.orderClosing.create({
      data: {
        dealId, closedById: user.id, closedByName: user.name, closingDate: c.view.closingDate, missingReason: left,
        missing: c.view.soft.length ? (c.view.soft.map((g) => ({ kind: g.kind, ref: g.ref, ack: g.ack ?? null })) as Prisma.InputJsonValue) : undefined,
        summary: snapshotOf(c.view) as Prisma.InputJsonValue,
      },
    });
    await tx.activity.create({
      data: {
        type: "NOTE", userId: user.id, accountId: c.deal.accountId, dealId, phase: "execute", source: left,
        subject: i.t(`Orden cerrada · fecha de cierre ${i.day(c.view.closingDate)}${left ? " · con datos pendientes" : ""}`, `Order closed · closing date ${i.day(c.view.closingDate)}${left ? " · with details pending" : ""}`).slice(0, 200),
      },
    });
    return "cerrada";
  });
  back(dealId, out);
}

/** Reopening always says why. The closing that was in force stays as history. */
export async function reopenOrder(dealId: string, fd: FormData) {
  const user = await requireUser();
  const i = makeI18n(user.lang);
  const deal = await db.deal.findUnique({ where: { id: dealId }, select: { ownerId: true, accountId: true } });
  if (!deal) redirect("/deals");
  if (!canCloseOrder(user, deal!.ownerId)) back(dealId, "e-permiso");
  const reason = txt(fd, "reason", 500);
  if (!reason) back(dealId, "e-motivo-reabrir");
  const n = await db.orderClosing.updateMany({ where: { dealId, reopenedAt: null }, data: { reopenedAt: new Date(), reopenedByName: user.name, reopenReason: reason } });
  if (!n.count) back(dealId, "e-no-cerrada");
  await db.activity.create({ data: { type: "NOTE", userId: user.id, accountId: deal!.accountId, dealId, phase: "execute", source: reason, subject: i.t("Orden reabierta", "Order reopened") } });
  back(dealId, "reabierta");
}

/** One missing detail, typed where the summary found it and saved in the record it belongs to. The server works out
 *  again what is missing, so only something truly missing on this Need can be filled. */
export async function fillGap(dealId: string, fd: FormData) {
  const user = await requireUser();
  const c = await loadClosing(dealId);
  if (!c) redirect("/deals");
  const { deal, view } = c!;
  const gap = view.gaps.find((g) => g.key === txt(fd, "gap", 160));
  if (!gap) back(dealId, "e-ya");
  const g = gap!;
  if (g.kind === "ACK") {
    if (!canEditMoney(user, deal.ownerId)) back(dealId, "e-permiso");
    const inv = [...view.rows.map((r) => r.delivery.invoice), ...view.others.map((o) => o.invoice)].find((x) => x?.id === g.invoiceId);
    const at = day(fd, "at") ?? today();
    if (!inv || at < addDays(inv.issuedAt, 0) || at > today()) back(dealId, "e-fecha");
    await db.invoiceStep.create({ data: { invoiceId: inv!.id, kind: g.ack!, at, byName: user.name } });
    back(dealId, "acuse");
  }
  if (g.kind !== "RECEIVER" && g.kind !== "OUT_TRACKING" && g.kind !== "IN_TRACKING") back(dealId, "e-ya");
  if (!canEditOps(user, deal.ownerId)) back(dealId, "e-permiso");
  const value = txt(fd, "value", 120);
  if (!value) back(dealId, "e-vacio");
  if (g.kind === "RECEIVER") await db.delivery.updateMany({ where: { id: g.deliveryId!, dealId }, data: { receivedByName: value } });
  else if (g.target?.kind === "DISPATCH") await db.dispatchOrder.updateMany({ where: { id: g.target.id, dealId }, data: { tracking: value!.slice(0, 80) } });
  else if (g.target?.kind === "SHIPMENT") await db.shipment.updateMany({ where: { id: g.target.id, dealId }, data: { tracking: value!.slice(0, 80) } });
  else if (g.target?.kind === "SPO") await db.supplierPO.updateMany({ where: { id: g.target.id, dealId }, data: { tracking: value } });
  back(dealId, "dato");
}
