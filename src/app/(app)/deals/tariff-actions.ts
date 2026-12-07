"use server";

import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { assertCanEditOps } from "@/lib/permissions";
import { aiGate } from "@/lib/ai";
import { COUNTRIES } from "@/lib/customer-fields";
import type { TariffInput } from "@/lib/tariff";
import { TARIFF_STALE_MS, launchTariffCheck, tariffPieces, tariffView, type TariffView } from "@/lib/tariff-check";

// "Posición arancelaria y restricciones" on the Need's Localizar tab (owner, 2026-12-07). Called from the block
// itself (components/TariffCheck.tsx).

export type TariffStart = { ok: true; check: TariffView } | { ok: false; reason: "OFF" | "CAP" | "PIECES" | "FROM" };

const country = (v: unknown) => { const c = String(v ?? "").trim().toUpperCase(); return COUNTRIES.some((x) => x.code === c) ? c : ""; };

async function editable(dealId: string) {
  const user = await requireUser();
  const deal = await db.deal.findUniqueOrThrow({ where: { id: dealId }, select: { ownerId: true } });
  assertCanEditOps(user, deal.ownerId);
  return user;
}

/** Starts a check with the SAVED pieces of the Need and the countries chosen in the block. */
export async function startTariffCheck(dealId: string, ask: { from: string; madeIn: string; to: string }): Promise<TariffStart> {
  const user = await editable(dealId);
  const to = country(ask?.to);
  if (!to) return { ok: false, reason: "FROM" };
  const pieces = await tariffPieces(dealId);
  if (!pieces.length) return { ok: false, reason: "PIECES" };
  // A double click must not pay for the same check twice.
  const running = await db.tariffCheck.findFirst({ where: { dealId, status: "RUNNING", createdAt: { gt: new Date(Date.now() - TARIFF_STALE_MS) } }, orderBy: { createdAt: "desc" }, select: { id: true } });
  if (running) { const v = await tariffView(running.id); if (v) return { ok: true, check: v }; }
  const gate = await aiGate();
  if (!gate.ok) return { ok: false, reason: gate.reason };
  const input: TariffInput = { from: country(ask?.from), madeIn: country(ask?.madeIn), to, pieces };
  const row = await db.tariffCheck.create({ data: { dealId, input: input as object, lang: user.lang === "EN" ? "EN" : "ES", userId: user.id, userName: user.name } });
  launchTariffCheck(row.id);
  return { ok: true, check: (await tariffView(row.id))! };
}

/** Asked every few seconds while a check runs. */
export async function tariffCheckState(id: string): Promise<TariffView | null> {
  await requireUser();
  return tariffView(id);
}

/** A person read the result and confirmed it (with the customs broker, the carrier…): their name, the day and
 *  their note are written on the check. `undo` takes the mark off. */
export async function confirmTariff(id: string, note: string, undo = false): Promise<TariffView | null> {
  const row = await db.tariffCheck.findUnique({ where: { id }, select: { dealId: true, status: true } });
  if (!row || row.status !== "DONE") return null;
  const user = await editable(row.dealId);
  await db.tariffCheck.update({ where: { id }, data: undo ? { confirmedAt: null, confirmedBy: null, confirmedNote: null } : { confirmedAt: new Date(), confirmedBy: user.name, confirmedNote: String(note ?? "").replace(/\s+/g, " ").trim().slice(0, 500) || null } });
  return tariffView(id);
}
