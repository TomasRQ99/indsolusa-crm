"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { assertCanEditOps } from "@/lib/permissions";
import { refreshApp } from "@/lib/revalidate";
import { RATING_POINTS, cleanProblems, cleanScore } from "@/lib/supplier-rating";
import { arrivalTitle } from "@/lib/early-arrival";

/** Saves (or changes) the team's rating of the supplier of a purchase whose products arrived. One per purchase. */
export async function rateSupplier(spoId: string, fd: FormData) {
  const user = await requireUser();
  const back = (qs: string): never => { refreshApp(); redirect(`/compras/${spoId}?${qs}#calificar`); };
  const spo = await db.supplierPO.findUniqueOrThrow({ where: { id: spoId }, select: { id: true, supplierId: true, receivedAt: true, deal: { select: { ownerId: true } }, _count: { select: { receipts: true } } } });
  assertCanEditOps(user, spo.deal.ownerId);
  // The rating is about what arrived: it opens with the first reception.
  if (!spo.receivedAt && !spo._count.receipts) back("err=cal-sin-recibir");
  const scores = Object.fromEntries(RATING_POINTS.map((p) => [p.key, cleanScore(fd.get(p.key))])) as Record<(typeof RATING_POINTS)[number]["key"], number | null>;
  // What went wrong, if anything: a report alone can be saved, without any score.
  const problems = cleanProblems(fd.getAll("problem"));
  if (!Object.values(scores).some((x) => x != null) && !problems.length) back("err=cal-vacia");
  const note = String(fd.get("note") ?? "").replace(/\r\n?/g, "\n").trim().slice(0, 600) || null;
  await db.supplierRating.upsert({
    where: { supplierPoId: spo.id },
    create: { supplierPoId: spo.id, supplierId: spo.supplierId, ...scores, problems, note, ratedById: user.id, ratedByName: user.name },
    update: { ...scores, problems, note, ratedById: user.id, ratedByName: user.name },
  });
  back("ok=calificado");
}

/** Closes the arrival notice (early, on time or late) of a purchase: the customer was told, or it is not needed. */
export async function ackEarlyArrival(spoId: string, fd: FormData) {
  const user = await requireUser();
  const spo = await db.supplierPO.findUniqueOrThrow({ where: { id: spoId }, select: { id: true, code: true, dealId: true, earlyDays: true, earlyAckAt: true, deal: { select: { ownerId: true, accountId: true } } } });
  assertCanEditOps(user, spo.deal.ownerId);
  const how = fd.get("how") === "SKIP" ? "SKIP" : "TOLD";
  const from = String(fd.get("from") ?? "");
  if (spo.earlyDays != null && !spo.earlyAckAt) {
    const what = arrivalTitle(spo.earlyDays, (es) => es, false).replace(/^Llegó/, "llegó");
    await db.supplierPO.update({ where: { id: spoId }, data: { earlyAckAt: new Date(), earlyAckByName: user.name, earlyAckHow: how } });
    await db.activity.create({ data: { type: "NOTE", subject: (how === "TOLD" ? `Se le avisó al cliente que ${spo.code} ${what}` : `${spo.code} ${what}: no hizo falta avisar al cliente`).slice(0, 200), userId: user.id, accountId: spo.deal.accountId, dealId: spo.dealId, phase: "execute", source: spo.earlyDays > 0 ? "Llegada anticipada" : spo.earlyDays < 0 ? "Llegada tardía" : "Llegada a tiempo" } });
  }
  refreshApp();
  redirect(from === "deal" ? `/deals/${spo.dealId}?ok=anticipada` : `/compras/${spoId}?ok=anticipada#anticipada`);
}
