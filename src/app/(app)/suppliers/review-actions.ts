"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { isGerencia } from "@/lib/permissions";
import { refreshApp } from "@/lib/revalidate";
import { REVIEW_MAX_FILE, REVIEW_MIMES, REVIEW_RESULTS, addYear, cleanChecks } from "@/lib/sagrilaft";

// SAGRILAFT del proveedor (owner, 2026-12-07). The study is made by a person; here it is written down and its PDF
// kept in the supplier's file. A record is never edited: a correction is a new record (Gerencia can remove a mistake).

const txt = (fd: FormData, k: string, max: number) => { const v = String(fd.get(k) ?? "").replace(/\s+/g, " ").trim().slice(0, max); return v || null; };
const back = (supplierId: string, qs: string): never => { refreshApp(); redirect(`/suppliers/${supplierId}?${qs}#sagrilaft`); };
const cleanName = (n: string) => n.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(0, 120) || "archivo";

async function storeFiles(reviewId: string, fd: FormData, field: string, kind: "STUDY" | "MAPS", room: number) {
  const files = fd.getAll(field).filter((f): f is File => f instanceof File && f.size > 0).slice(0, Math.max(0, room));
  let saved = 0, skipped = 0;
  for (const f of files) {
    if (f.size > REVIEW_MAX_FILE || !REVIEW_MIMES.includes(f.type)) { skipped++; continue; }
    await db.supplierReviewFile.create({ data: { reviewId, kind, fileName: cleanName(f.name), mime: f.type, size: f.size, data: new Uint8Array(await f.arrayBuffer()) } });
    saved++;
  }
  return { saved, skipped };
}

export async function recordReview(supplierId: string, fd: FormData) {
  const user = await requireUser();
  await db.supplier.findUniqueOrThrow({ where: { id: supplierId }, select: { id: true } });
  const day = String(fd.get("reviewedAt") ?? "");
  const reviewedAt = /^\d{4}-\d{2}-\d{2}$/.test(day) ? new Date(`${day}T12:00:00Z`) : null;
  const result = REVIEW_RESULTS.find((r) => r.k === fd.get("result"))?.k ?? null;
  if (!reviewedAt || Number.isNaN(reviewedAt.getTime()) || reviewedAt.getTime() > Date.now() + 86_400_000) back(supplierId, "err=sag-fecha");
  if (!result) back(supplierId, "err=sag-resultado");
  const mapsUrl = (() => { const u = txt(fd, "mapsUrl", 600); if (!u) return null; try { const x = new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`); return x.protocol === "https:" || x.protocol === "http:" ? x.toString() : null; } catch { return null; } })();
  const first = (await db.supplierReview.count({ where: { supplierId } })) === 0;
  const row = await db.supplierReview.create({ data: {
    supplierId, reviewedAt: reviewedAt!, validUntil: addYear(reviewedAt!), kind: first ? "FIRST" : "ANNUAL", result: result!,
    checks: cleanChecks(fd.getAll("checks")), partners: txt(fd, "partners", 600), provider: txt(fd, "provider", 160),
    mapsUrl, mapsAddress: txt(fd, "mapsAddress", 300), note: txt(fd, "note", 1000), recordedById: user.id, recordedByName: user.name,
  } });
  const a = await storeFiles(row.id, fd, "study", "STUDY", 4);
  const b = await storeFiles(row.id, fd, "mapsFile", "MAPS", 2);
  back(supplierId, `ok=${a.skipped + b.skipped ? "sag-parte" : a.saved ? "sag" : "sag-sin-pdf"}`);
}

/** The PDF arrived after the record was written: it is added to that same record. */
export async function addReviewFiles(reviewId: string, fd: FormData) {
  await requireUser();
  const r = await db.supplierReview.findUniqueOrThrow({ where: { id: reviewId }, select: { supplierId: true, _count: { select: { files: true } } } });
  const kind = fd.get("kind") === "MAPS" ? "MAPS" : "STUDY";
  const x = await storeFiles(reviewId, fd, "files", kind, 8 - r._count.files);
  back(r.supplierId, `ok=${x.saved ? (x.skipped ? "sag-parte" : "sag-archivo") : "sag-nada"}`);
}

export async function removeReview(reviewId: string) {
  const user = await requireUser();
  const r = await db.supplierReview.findUniqueOrThrow({ where: { id: reviewId }, select: { supplierId: true } });
  if (!isGerencia(user)) back(r.supplierId, "err=sag-permiso");
  await db.supplierReview.delete({ where: { id: reviewId } });
  back(r.supplierId, "ok=sag-quitado");
}
