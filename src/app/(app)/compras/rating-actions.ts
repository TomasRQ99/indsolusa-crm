"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { assertCanEditOps } from "@/lib/permissions";
import { refreshApp } from "@/lib/revalidate";
import { RATING_POINTS, cleanScore } from "@/lib/supplier-rating";

/** Saves (or changes) the team's rating of the supplier of a purchase whose products arrived. One per purchase. */
export async function rateSupplier(spoId: string, fd: FormData) {
  const user = await requireUser();
  const back = (qs: string): never => { refreshApp(); redirect(`/compras/${spoId}?${qs}#calificar`); };
  const spo = await db.supplierPO.findUniqueOrThrow({ where: { id: spoId }, select: { id: true, supplierId: true, receivedAt: true, deal: { select: { ownerId: true } }, _count: { select: { receipts: true } } } });
  assertCanEditOps(user, spo.deal.ownerId);
  // The rating is about what arrived: it opens with the first reception.
  if (!spo.receivedAt && !spo._count.receipts) back("err=cal-sin-recibir");
  const scores = Object.fromEntries(RATING_POINTS.map((p) => [p.key, cleanScore(fd.get(p.key))])) as Record<(typeof RATING_POINTS)[number]["key"], number | null>;
  if (!Object.values(scores).some((x) => x != null)) back("err=cal-vacia");
  const note = String(fd.get("note") ?? "").replace(/\r\n?/g, "\n").trim().slice(0, 600) || null;
  await db.supplierRating.upsert({
    where: { supplierPoId: spo.id },
    create: { supplierPoId: spo.id, supplierId: spo.supplierId, ...scores, note, ratedById: user.id, ratedByName: user.name },
    update: { ...scores, note, ratedById: user.id, ratedByName: user.name },
  });
  back("ok=calificado");
}
