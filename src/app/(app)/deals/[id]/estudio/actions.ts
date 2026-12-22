"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { assertCanEditOps } from "@/lib/permissions";
import { refreshApp } from "@/lib/revalidate";
import { buildStudy, rowLabel } from "@/lib/purchase-study";

// Estudio de mercado de compra (owner, 2026-12-07): the negotiator's decision, kept with the comparison exactly as
// it was that day. The comparison is rebuilt here, never taken from the browser.
export async function saveStudy(dealId: string, fd: FormData) {
  const user = await requireUser();
  const deal = await db.deal.findUniqueOrThrow({ where: { id: dealId }, select: { ownerId: true } });
  assertCanEditOps(user, deal.ownerId);
  const study = await buildStudy(dealId);
  const key = String(fd.get("chosen") ?? "");
  const row = study.pieces.flatMap((p) => p.rows).find((r) => r.key === key) ?? null;
  const reason = String(fd.get("reason") ?? "").replace(/\s+/g, " ").trim().slice(0, 800) || null;
  if (!row && !reason) { redirect(`/deals/${dealId}/estudio?err=decision#decision`); }
  await db.purchaseStudy.create({ data: { dealId, snapshot: study as object, chosenKey: row?.key ?? null, chosenLabel: row ? rowLabel(row) : null, reason, decidedById: user.id, decidedByName: user.name } });
  refreshApp();
  redirect(`/deals/${dealId}/estudio?ok=guardado#decision`);
}
