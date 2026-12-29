"use server";

import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { assertCanEdit } from "@/lib/permissions";
import { aiGate } from "@/lib/ai";
import { cleanCountryOrAdded } from "@/lib/customer-fields";
import { calcWhere } from "@/lib/quote-options-db";
import { PRICE_STALE_MS, launchPriceStudy, pricePieces, priceView } from "@/lib/price-study";
import type { PriceInput, PriceView } from "@/lib/price-market";

// «Investigar el precio de mercado» on the cost sheet (owner, 2026-12-29). Called from the block itself
// (components/PriceStudy.tsx), which sits inside the sheet's form: nothing here saves the sheet, and nothing here
// touches a price. The Eságara is changed by the person, on the sheet, and saved with the sheet's own button.

export type PriceStart = { ok: true; study: PriceView } | { ok: false; reason: "OFF" | "PIECES" };

const line = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/** Starts a research on one SAVED piece of the sheet (the Need's, or the quote's when asked from the quote). */
export async function startPriceStudy(dealId: string, quoteId: string | null, ask: { pieceId: string; unit: string; brand: string; country: string; details: string }): Promise<PriceStart> {
  const user = await requireUser();
  const deal = await db.deal.findUniqueOrThrow({ where: { id: dealId }, select: { ownerId: true } });
  assertCanEdit(user, deal.ownerId);
  const { pieces } = await pricePieces(dealId, quoteId);
  const piece = pieces.find((p) => p.id === String(ask?.pieceId ?? "")) ?? (pieces.length === 1 ? pieces[0] : null);
  if (!piece || piece.description.trim().length < 3) return { ok: false, reason: "PIECES" };
  // A double click must not pay for the same research twice.
  const running = await db.priceStudy.findFirst({ where: { ...(await calcWhere(dealId, quoteId)), status: "RUNNING", createdAt: { gt: new Date(Date.now() - PRICE_STALE_MS) } }, orderBy: { createdAt: "desc" }, select: { id: true } });
  if (running) { const v = await priceView(running.id); if (v) return { ok: true, study: v }; }
  const gate = await aiGate();
  if (!gate.ok) return { ok: false, reason: "OFF" };
  const input: PriceInput = {
    n: piece.n, pieceId: piece.id, code: piece.code, description: piece.description, qty: piece.qty,
    unit: line(ask?.unit, 120), brand: line(ask?.brand, 80), country: cleanCountryOrAdded(ask?.country) ?? "", details: line(ask?.details, 400),
  };
  const row = await db.priceStudy.create({ data: { dealId, quoteId: quoteId || null, input: input as object, lang: user.lang === "EN" ? "EN" : "ES", userId: user.id, userName: user.name } });
  launchPriceStudy(row.id);
  return { ok: true, study: (await priceView(row.id))! };
}

/** Asked every few seconds while a research runs. */
export async function priceStudyState(id: string): Promise<PriceView | null> {
  await requireUser();
  return priceView(id);
}
