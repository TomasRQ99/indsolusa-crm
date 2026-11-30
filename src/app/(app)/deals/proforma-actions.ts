"use server";

import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { assertCanEdit } from "@/lib/permissions";
import { AiError, aiGate } from "@/lib/ai";
import { PROFORMA_MAX_BYTES, PROFORMA_MIMES, readProforma, type ProformaMime, type ProformaRead } from "@/lib/proforma-read";

// "Llenar con IA" on the cost sheet (owner, 2026-11-30). Reads the supplier's proforma (or a carrier's quote) and
// hands back a proposal. Nothing is saved here and the document is not stored: the person accepts the values on
// the sheet and saves it with the sheet's own button.

export type ProformaOut = { ok: true; read: ProformaRead } | { ok: false; reason: "OFF" | "CAP" | "EMPTY" | "TYPE" | "BIG" | "REFUSED" | "FAIL"; note?: string };

export async function readProformaForSheet(dealId: string, fd: FormData): Promise<ProformaOut> {
  const user = await requireUser();
  const deal = await db.deal.findUniqueOrThrow({ where: { id: dealId }, select: { ownerId: true } });
  assertCanEdit(user, deal.ownerId);
  const f = fd.get("file");
  const file = f instanceof File && f.size > 0 ? f : null;
  const text = String(fd.get("text") ?? "").trim();
  if (!file && text.length < 20) return { ok: false, reason: "EMPTY" };
  if (file && file.size > PROFORMA_MAX_BYTES) return { ok: false, reason: "BIG" };
  // The browser's type first; the file's ending when the browser gives none.
  const byName = /\.pdf$/i.test(file?.name ?? "") ? "application/pdf" : /\.jpe?g$/i.test(file?.name ?? "") ? "image/jpeg" : /\.png$/i.test(file?.name ?? "") ? "image/png" : /\.webp$/i.test(file?.name ?? "") ? "image/webp" : "";
  const mime = file ? (PROFORMA_MIMES as readonly string[]).includes(file.type) ? file.type : byName : "";
  if (file && !mime) return { ok: false, reason: "TYPE" };
  const gate = await aiGate();
  if (!gate.ok) return { ok: false, reason: gate.reason };
  try {
    const read = await readProforma({ file: file ? { bytes: Buffer.from(await file.arrayBuffer()), mime: mime as ProformaMime } : null, text, lang: user.lang === "EN" ? "EN" : "ES", userName: user.name });
    return { ok: true, read };
  } catch (e) {
    if (e instanceof AiError && (e.code === "OFF" || e.code === "CAP" || e.code === "REFUSED")) return { ok: false, reason: e.code };
    return { ok: false, reason: "FAIL", note: e instanceof AiError && e.message !== e.code ? e.message.slice(0, 200) : undefined };
  }
}
