"use server";

import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { assertCanEdit } from "@/lib/permissions";
import { aiGate } from "@/lib/ai";
import { cleanCountryOrAdded } from "@/lib/customer-fields";
import { cleanApps, optionAmounts, type DutyInput } from "@/lib/duty";
import { calcWhere } from "@/lib/quote-options-db";
import { DUTY_STALE_MS, dutyValues, dutyView, launchDutyCheck, type DutyView } from "@/lib/duty-check";

// "Calcular con IA" beside Impuestos on the cost sheet (owner, 2026-11-30). Called from the block itself
// (components/DutyCheck.tsx), which sits inside the sheet's form: nothing here saves the sheet.

export type DutyStart = { ok: true; check: DutyView } | { ok: false; reason: "OFF" | "CAP" | "PIECES" | "FROM" };

const country = (v: unknown) => cleanCountryOrAdded(v) ?? "";

async function editable(dealId: string) {
  const user = await requireUser();
  const deal = await db.deal.findUniqueOrThrow({ where: { id: dealId }, select: { ownerId: true } });
  assertCanEdit(user, deal.ownerId);
  return user;
}

/** Starts a check with what the person chose in the block. The pieces and their values are the SAVED ones of the
 *  sheet (the Need's, or the quote's when asked from the quote). */
export async function startDutyCheck(dealId: string, quoteId: string | null, ask: { from: string; madeIn: string; to: string; toPlace: string; apps: string[] }): Promise<DutyStart> {
  const user = await editable(dealId);
  const from = country(ask?.from), to = country(ask?.to);
  if (!from || !to) return { ok: false, reason: "FROM" };
  const values = await dutyValues(dealId, quoteId);
  if (!values.pieces.length) return { ok: false, reason: "PIECES" };
  // A double click must not pay for the same check twice.
  const running = await db.dutyCheck.findFirst({ where: { ...(await calcWhere(dealId, quoteId)), status: "RUNNING", createdAt: { gt: new Date(Date.now() - DUTY_STALE_MS) } }, orderBy: { createdAt: "desc" }, select: { id: true } });
  if (running) { const v = await dutyView(running.id); if (v) return { ok: true, check: v }; }
  const gate = await aiGate();
  if (!gate.ok) return { ok: false, reason: gate.reason };
  const input: DutyInput = {
    from, madeIn: country(ask?.madeIn), to, toPlace: String(ask?.toPlace ?? "").replace(/\s+/g, " ").trim().slice(0, 80),
    apps: cleanApps(ask?.apps), pieces: values.pieces, productUsd: values.productUsd, freightUsd: values.freightUsd,
  };
  const row = await db.dutyCheck.create({ data: { dealId, quoteId: quoteId || null, input: input as object, lang: user.lang === "EN" ? "EN" : "ES", userId: user.id, userName: user.name } });
  launchDutyCheck(row.id);
  return { ok: true, check: (await dutyView(row.id))! };
}

/** Asked every few seconds while a check runs. */
export async function dutyCheckState(id: string): Promise<DutyView | null> {
  await requireUser();
  return dutyView(id);
}

/** The person picked one option: it is written on the check (which one, how much it gave, who, when). The amount is
 *  worked out here again from the saved sheet, never taken from the browser. The sheet itself is saved by the person. */
export async function chooseDuty(id: string, option: number): Promise<{ ok: true; amount: number; check: DutyView } | { ok: false }> {
  const row = await db.dutyCheck.findUnique({ where: { id }, select: { id: true, dealId: true, quoteId: true, status: true } });
  if (!row || row.status !== "DONE") return { ok: false };
  const user = await editable(row.dealId);
  const v = await dutyView(id);
  const opt = v?.result?.options[option];
  if (!v || !v.result || !opt) return { ok: false };
  const values = await dutyValues(row.dealId, row.quoteId);
  const amount = optionAmounts(opt, v.result.valuation, values).total;
  await db.dutyCheck.update({ where: { id }, data: { chosen: option, chosenAmount: amount.toFixed(2), chosenAt: new Date(), chosenBy: user.name } });
  return { ok: true, amount, check: (await dutyView(id))! };
}
