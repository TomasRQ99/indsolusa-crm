// SAGRILAFT del proveedor (owner, 2026-12-07): "cada año hagamos un estudio o revisión del proveedor (Sagrilaft /
// Sarlaft), es un estudio de la empresa y los socios que no laven activos, armas y otras cosas. El estudio lo debemos
// hacer cada vez que tenemos un proveedor nuevo y cada año, también una revisión de Google Maps confirmando que la
// empresa existe; el pdf o registro debe quedar en el archivo de cada proveedor".
//
// SOLU does not make the study: a person (or the firm the company hires) does. SOLU keeps the record and its PDF in
// the supplier's file, counts the year, and says so wherever the supplier is about to be used.
import { db } from "./db";

type T = (es: string, en: string) => string;

/** A study is good for one year from the day it was made. */
export const REVIEW_VALID_DAYS = 365;
/** From this many days before it runs out, SOLU starts saying it is time to renew. */
export const REVIEW_SOON_DAYS = 30;
/** A supplier counts as "active" (it goes into the pending list and the bell) with a purchase order this recent. */
export const ACTIVE_DAYS = 365;
export const REVIEW_MAX_FILE = 10 * 1024 * 1024;
export const REVIEW_MIMES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];

export const REVIEW_RESULTS = [
  { k: "CLEAR", es: "Sin hallazgos: se puede trabajar con el proveedor", en: "No findings: the supplier can be worked with" },
  { k: "FINDINGS", es: "Con observaciones: se puede trabajar, con cuidado", en: "With remarks: can be worked with, carefully" },
  { k: "REJECTED", es: "No pasa: no se debe comprar a este proveedor", en: "Does not pass: do not buy from this supplier" },
] as const;
export type ReviewResult = (typeof REVIEW_RESULTS)[number]["k"];

export const REVIEW_CHECKS = [
  { k: "COMPANY", es: "La empresa se consultó en las listas restrictivas (OFAC, ONU y las demás del estudio)", en: "The company was looked up on the restrictive lists (OFAC, UN and the others in the study)" },
  { k: "PARTNERS", es: "Los socios y el representante legal se consultaron en las mismas listas", en: "The partners and the legal representative were looked up on the same lists" },
  { k: "MAPS", es: "Se confirmó en Google Maps que la empresa existe en esa dirección", en: "Google Maps confirmed the company exists at that address" },
] as const;
export type ReviewCheck = (typeof REVIEW_CHECKS)[number]["k"];
export const cleanChecks = (v: unknown[]): ReviewCheck[] => REVIEW_CHECKS.map((c) => c.k).filter((k) => v.includes(k));
export const resultLabel = (k: string, t: T) => { const r = REVIEW_RESULTS.find((x) => x.k === k); return r ? t(r.es, r.en) : k; };

/** NONE: never made · EXPIRED: older than a year · SOON: runs out within 30 days · OK · REJECTED: the last study says no. */
export type ReviewState = "NONE" | "EXPIRED" | "SOON" | "OK" | "REJECTED";
export type ReviewStatus = { state: ReviewState; reviewedAt: Date | null; validUntil: Date | null; /** days left (negative: days past) */ days: number | null; result: ReviewResult | null };

const DAY = 86_400_000;
export const addYear = (d: Date) => new Date(d.getTime() + REVIEW_VALID_DAYS * DAY);

export function reviewStatus(last: { reviewedAt: Date; validUntil: Date; result: string } | null | undefined, now: Date): ReviewStatus {
  if (!last) return { state: "NONE", reviewedAt: null, validUntil: null, days: null, result: null };
  const days = Math.floor((last.validUntil.getTime() - now.getTime()) / DAY);
  const result = (REVIEW_RESULTS.find((r) => r.k === last.result)?.k ?? "CLEAR") as ReviewResult;
  const state: ReviewState = result === "REJECTED" ? "REJECTED" : days < 0 ? "EXPIRED" : days <= REVIEW_SOON_DAYS ? "SOON" : "OK";
  return { state, reviewedAt: last.reviewedAt, validUntil: last.validUntil, days, result };
}

export const stateTone = (s: ReviewState) => (s === "OK" ? "ok" : s === "SOON" ? "attn" : s === "NONE" ? "attn" : "risk");
/** Whether something must be done before buying from this supplier. */
export const needsReview = (s: ReviewState) => s !== "OK" && s !== "SOON";

export function stateLabel(st: ReviewStatus, t: T, day: (d: Date) => string): string {
  switch (st.state) {
    case "NONE": return t("Sin estudio SAGRILAFT", "No SAGRILAFT study");
    case "REJECTED": return t("SAGRILAFT: no pasa", "SAGRILAFT: does not pass");
    case "EXPIRED": return t(`SAGRILAFT vencido el ${day(st.validUntil!)}`, `SAGRILAFT expired on ${day(st.validUntil!)}`);
    case "SOON": return t(`SAGRILAFT vence en ${st.days} día${st.days === 1 ? "" : "s"}`, `SAGRILAFT runs out in ${st.days} day${st.days === 1 ? "" : "s"}`);
    default: return t(`SAGRILAFT vigente hasta ${day(st.validUntil!)}`, `SAGRILAFT valid until ${day(st.validUntil!)}`);
  }
}

/** What to do, in one sentence, for the note shown where the supplier is about to be used. */
export function stateAdvice(st: ReviewStatus, name: string, t: T): string {
  switch (st.state) {
    case "NONE": return t(`${name} todavía no tiene el estudio SAGRILAFT (la empresa y sus socios en listas, y Google Maps). Hay que hacerlo con cada proveedor nuevo, antes de comprarle.`, `${name} has no SAGRILAFT study yet (the company and its partners on the lists, and Google Maps). It must be made for every new supplier, before buying from it.`);
    case "REJECTED": return t(`El último estudio SAGRILAFT de ${name} dice que no pasa. No se le debe comprar hasta que Gerencia lo revise.`, `${name}'s last SAGRILAFT study says it does not pass. Do not buy from it until Management reviews it.`);
    case "EXPIRED": return t(`El estudio SAGRILAFT de ${name} tiene más de un año. Hay que repetirlo antes de la próxima compra.`, `${name}'s SAGRILAFT study is more than a year old. It must be repeated before the next purchase.`);
    case "SOON": return t(`El estudio SAGRILAFT de ${name} está por cumplir el año: conviene repetirlo ya.`, `${name}'s SAGRILAFT study is about to turn one year old: better repeat it now.`);
    default: return "";
  }
}

/** Where to look the company up by hand, opened in another tab. */
export const mapsSearchUrl = (name: string, country?: string | null) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([name, country].filter(Boolean).join(", "))}`;
export const LIST_LINKS = [
  { es: "OFAC (lista Clinton)", en: "OFAC (SDN list)", href: "https://sanctionssearch.ofac.treas.gov/" },
  { es: "Naciones Unidas", en: "United Nations", href: "https://main.un.org/securitycouncil/es/content/un-sc-consolidated-list" },
  { es: "Unión Europea", en: "European Union", href: "https://www.sanctionsmap.eu/" },
] as const;

/** The last study of each supplier (all of them, or the given ones). */
export async function lastReviews(supplierIds?: string[]): Promise<Map<string, { id: string; reviewedAt: Date; validUntil: Date; result: string }>> {
  const rows = await db.supplierReview.findMany({
    where: supplierIds ? { supplierId: { in: supplierIds } } : {},
    orderBy: [{ reviewedAt: "desc" }, { createdAt: "desc" }],
    select: { id: true, supplierId: true, reviewedAt: true, validUntil: true, result: true },
  });
  const out = new Map<string, { id: string; reviewedAt: Date; validUntil: Date; result: string }>();
  for (const r of rows) if (!out.has(r.supplierId)) out.set(r.supplierId, r);
  return out;
}

export async function supplierReviewStatus(supplierId: string, now = new Date()): Promise<ReviewStatus> {
  return reviewStatus((await lastReviews([supplierId])).get(supplierId), now);
}

/** Suppliers the company is buying from (an open purchase order, or one in the last year) whose study is missing,
 *  expired or negative. These are the ones the bell and «SAGRILAFT pendiente» talk about. */
export async function pendingReviews(now = new Date()): Promise<{ id: string; name: string; status: ReviewStatus }[]> {
  const since = new Date(now.getTime() - ACTIVE_DAYS * DAY);
  const active = await db.supplier.findMany({
    where: { isTest: false, pos: { some: { OR: [{ receivedAt: null }, { createdAt: { gte: since } }] } } },
    select: { id: true, name: true }, orderBy: { name: "asc" },
  });
  if (!active.length) return [];
  const last = await lastReviews(active.map((s) => s.id));
  return active.map((s) => ({ ...s, status: reviewStatus(last.get(s.id), now) })).filter((s) => needsReview(s.status.state));
}
