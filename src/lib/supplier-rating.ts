// The team's own rating of a supplier, given when the products of a purchase arrive (owner, 2026-12-03:
// "calificar proveedores al llegar los productos, por cumplimiento, por precio, por respuestas, por disponibilidad,
// por verdad"). One rating per purchase order, 1 to 5 on each point; a point nobody can judge is left empty.
// The facts SOLU measures (dates, reply times) stay next to it: the rating is the team's opinion, not a formula.
import { db } from "./db";

export const RATING_POINTS = [
  { key: "delivery", es: "Cumplimiento", en: "Delivery", hintEs: "¿Entregó lo pedido, completo y en la fecha que prometió?", hintEn: "Did they deliver what was ordered, complete and on the date they promised?" },
  { key: "price", es: "Precio", en: "Price", hintEs: "¿El precio fue bueno y lo sostuvo hasta el final?", hintEn: "Was the price good, and did they hold it to the end?" },
  { key: "replies", es: "Respuestas", en: "Replies", hintEs: "¿Respondió rápido y claro a nuestros correos y preguntas?", hintEn: "Did they answer our emails and questions quickly and clearly?" },
  { key: "availability", es: "Disponibilidad", en: "Availability", hintEs: "¿Tenía el producto cuando dijo que lo tenía?", hintEn: "Did they have the product when they said they had it?" },
  { key: "truth", es: "Verdad", en: "Truthfulness", hintEs: "¿Lo que dijo coincidió con lo que llegó (original, estado, plazos)?", hintEn: "Did what they said match what arrived (genuine, condition, lead times)?" },
] as const;
export type RatingKey = (typeof RATING_POINTS)[number]["key"];
export type RatingRow = Record<RatingKey, number | null>;

/** From this average on, a supplier is shown as «bien calificado» and offered as an alternative. */
export const GOOD_FROM = 4;
/** Under this average the rating shows as a warning. */
export const WEAK_UNDER = 3;

export const cleanScore = (v: unknown) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 1 && n <= 5 ? n : null; };
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
/** The average of the points that were rated on one purchase. */
export const rowAverage = (r: RatingRow) => mean(RATING_POINTS.map((p) => r[p.key]).filter((x): x is number => x != null));

export type RatingSummary = { count: number; avg: number | null; points: Record<RatingKey, { avg: number | null; count: number }>; last: Date | null };

export function summarize(rows: (RatingRow & { createdAt: Date })[]): RatingSummary {
  const points = Object.fromEntries(RATING_POINTS.map((p) => { const xs = rows.map((r) => r[p.key]).filter((x): x is number => x != null); return [p.key, { avg: mean(xs), count: xs.length }]; })) as RatingSummary["points"];
  // The supplier's average is the average of its purchases, so a purchase rated on one point weighs as one purchase.
  const per = rows.map(rowAverage).filter((x): x is number => x != null);
  return { count: per.length, avg: mean(per), points, last: rows.length ? rows.map((r) => r.createdAt).sort((a, b) => +b - +a)[0] : null };
}

/** The rating summary of each supplier that has at least one rating. */
export async function ratingSummaries(supplierIds?: string[]): Promise<Map<string, RatingSummary>> {
  const rows = await db.supplierRating.findMany({ where: supplierIds ? { supplierId: { in: supplierIds } } : {}, select: { supplierId: true, delivery: true, price: true, replies: true, availability: true, truth: true, createdAt: true } });
  const by = new Map<string, typeof rows>();
  for (const r of rows) { if (!by.has(r.supplierId)) by.set(r.supplierId, []); by.get(r.supplierId)!.push(r); }
  return new Map([...by].map(([id, xs]) => [id, summarize(xs)]));
}

export const isGood = (s: RatingSummary | null | undefined) => !!s && s.avg != null && s.avg >= GOOD_FROM;
/** "4,3" in Spanish, "4.3" in English. */
export const scoreText = (v: number, es: boolean) => v.toFixed(1).replace(".", es ? "," : ".");
