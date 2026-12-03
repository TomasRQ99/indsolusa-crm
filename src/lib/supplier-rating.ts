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

/** What the team can report about a supplier after a purchase (owner, 2026-12-03: "letting us report if they lied
 *  about the product, went non contact after delivery, delivered late, etc"). Serious ones take away «bien calificado». */
export const PROBLEMS = [
  { key: "LIED", serious: true, es: "Mintió sobre el producto", en: "Lied about the product", hintEs: "Lo que llegó no era lo que dijo: original, estado, modelo o cantidad.", hintEn: "What arrived was not what they said: genuine, condition, model or quantity." },
  { key: "NO_CONTACT", serious: true, es: "Dejó de responder después de entregar", en: "Stopped answering after delivery", hintEs: "No contesta reclamos, garantía ni preguntas.", hintEn: "No answer to claims, warranty or questions." },
  { key: "LATE", serious: false, es: "Entregó tarde", en: "Delivered late", hintEs: "Después de la fecha que prometió.", hintEn: "After the date they promised." },
  { key: "INCOMPLETE", serious: false, es: "Llegó incompleto", en: "Arrived incomplete", hintEs: "Faltaron unidades, partes o accesorios.", hintEn: "Units, parts or accessories were missing." },
  { key: "DAMAGED", serious: false, es: "Llegó dañado o mal empacado", en: "Arrived damaged or badly packed", hintEs: "", hintEn: "" },
  { key: "PRICE_CHANGED", serious: false, es: "Cambió el precio después de confirmar", en: "Changed the price after confirming", hintEs: "O cobró cargos que no había dicho.", hintEn: "Or charged fees they had not mentioned." },
  { key: "DOCS", serious: false, es: "Documentos faltantes o con errores", en: "Missing or wrong documents", hintEs: "Factura, certificados, lista de empaque.", hintEn: "Invoice, certificates, packing list." },
] as const;
export type ProblemKey = (typeof PROBLEMS)[number]["key"];
export const cleanProblems = (v: unknown[]): ProblemKey[] => PROBLEMS.map((p) => p.key).filter((k) => v.includes(k));
export const problemLabel = (k: string, es: boolean) => { const p = PROBLEMS.find((x) => x.key === k); return p ? (es ? p.es : p.en) : k; };

export type RatingSummary = { count: number; avg: number | null; points: Record<RatingKey, { avg: number | null; count: number }>; last: Date | null; /** reports by kind, most frequent first */ problems: { key: ProblemKey; count: number }[]; serious: number };

export function summarize(rows: (RatingRow & { createdAt: Date; problems?: string[] })[]): RatingSummary {
  const problems = PROBLEMS.map((p) => ({ key: p.key as ProblemKey, count: rows.filter((r) => (r.problems ?? []).includes(p.key)).length })).filter((x) => x.count).sort((a, b) => b.count - a.count);
  const serious = problems.filter((x) => PROBLEMS.find((p) => p.key === x.key)!.serious).reduce((n, x) => n + x.count, 0);
  const points = Object.fromEntries(RATING_POINTS.map((p) => { const xs = rows.map((r) => r[p.key]).filter((x): x is number => x != null); return [p.key, { avg: mean(xs), count: xs.length }]; })) as RatingSummary["points"];
  // The supplier's average is the average of its purchases, so a purchase rated on one point weighs as one purchase.
  const per = rows.map(rowAverage).filter((x): x is number => x != null);
  return { count: per.length, avg: mean(per), points, last: rows.length ? rows.map((r) => r.createdAt).sort((a, b) => +b - +a)[0] : null, problems, serious };
}

/** The rating summary of each supplier that has at least one rating. */
export async function ratingSummaries(supplierIds?: string[]): Promise<Map<string, RatingSummary>> {
  const rows = await db.supplierRating.findMany({ where: supplierIds ? { supplierId: { in: supplierIds } } : {}, select: { supplierId: true, delivery: true, price: true, replies: true, availability: true, truth: true, problems: true, createdAt: true } });
  const by = new Map<string, typeof rows>();
  for (const r of rows) { if (!by.has(r.supplierId)) by.set(r.supplierId, []); by.get(r.supplierId)!.push(r); }
  return new Map([...by].map(([id, xs]) => [id, summarize(xs)]));
}

/** Well rated: average of 4 or more, and nobody reported that it lied or stopped answering. */
export const isGood = (s: RatingSummary | null | undefined) => !!s && s.avg != null && s.avg >= GOOD_FROM && s.serious === 0;
/** "2 reportes: entregó tarde (2), mintió sobre el producto" for a line of facts. */
export const problemsText = (s: RatingSummary, es: boolean) => { const n = s.problems.reduce((t, x) => t + x.count, 0); return `${n} ${es ? (n === 1 ? "reporte" : "reportes") : (n === 1 ? "report" : "reports")}: ${s.problems.map((x) => problemLabel(x.key, es).toLowerCase() + (x.count > 1 ? ` (${x.count})` : "")).join(", ")}`; };
/** "4,3" in Spanish, "4.3" in English. */
export const scoreText = (v: number, es: boolean) => v.toFixed(1).replace(".", es ? "," : ".");
