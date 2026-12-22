// Reputación interna de un proveedor (owner, 2026-12-03): "el sistema puede tomar estas notificaciones para calificar
// el proveedor y así generar una «reputación» interna para saber qué tan confiables son, afectando así el puntaje".
//
// One number from 0 to 100, worked out by rule from three things SOLU already keeps:
//   1. Puntualidad — every purchase received in full, against the date it was expected. SOLU records it by itself
//      when the reception is saved (early, on time or late): nobody has to mark anything.
//   2. Calificación del equipo — the 1 to 5 the team gives on the purchase order.
//   3. Reportes — what the team reported (lied about the product, stopped answering...).
// No history, no reputation: a supplier is never marked down for being new.
import { db } from "./db";
import { PROBLEMS, rowAverage, scoreText, type ProblemKey } from "./supplier-rating";

/** Points of one arrival, by how many whole days after the expected date it came (0 or less = on time or early). */
export const punctualityPoints = (daysLate: number) => (daysLate <= 0 ? 100 : daysLate <= 3 ? 60 : daysLate <= 7 ? 30 : 0);
/** What each report takes away. A late delivery SOLU already measured is not counted twice. */
export const REPORT_PENALTY = { serious: 25, other: 8 } as const;
/** With a report that it lied or stopped answering, the reputation never shows above this. */
export const SERIOUS_CAP = 45;
export const REP_LEVELS = [
  { from: 80, key: "HIGH", es: "Muy confiable", en: "Very reliable", tone: "ok" },
  { from: 60, key: "GOOD", es: "Confiable", en: "Reliable", tone: "ok" },
  { from: 40, key: "FAIR", es: "Con reservas", en: "With reservations", tone: "attn" },
  { from: 0, key: "LOW", es: "Poco confiable", en: "Unreliable", tone: "risk" },
] as const;
export const repLevel = (score: number) => REP_LEVELS.find((l) => score >= l.from)!;

export type Reputation = {
  /** 0 to 100, or null while there is nothing to judge by */
  score: number | null;
  arrivals: { measured: number; early: number; onTime: number; late: number; avgLateDays: number | null; points: number | null };
  team: { count: number; avg: number | null; points: number | null };
  reports: { serious: number; other: number; penalty: number; kinds: { key: ProblemKey; count: number }[] };
  capped: boolean;
};

const DAY = 86_400_000;
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

/** The reputation of each of these suppliers (all of them when no ids are given). */
export async function reputations(supplierIds?: string[]): Promise<Map<string, Reputation>> {
  const where = supplierIds ? { supplierId: { in: supplierIds } } : {};
  const [pos, ratings] = await Promise.all([
    db.supplierPO.findMany({ where: { ...where, receivedAt: { not: null } }, select: { id: true, supplierId: true, receivedAt: true, earlyDays: true, eta: true, carrierEta: true } }),
    db.supplierRating.findMany({ where, select: { supplierId: true, supplierPoId: true, delivery: true, price: true, replies: true, availability: true, truth: true, problems: true } }),
  ]);
  const ids = new Set([...pos.map((p) => p.supplierId), ...ratings.map((r) => r.supplierId)]);
  const out = new Map<string, Reputation>();
  for (const id of ids) {
    // Days late of each measured arrival. Purchases received before SOLU recorded it are measured from their dates.
    const late = pos.filter((p) => p.supplierId === id).map((p) => {
      if (p.earlyDays != null) return { id: p.id, days: -p.earlyDays };
      const exp = p.eta ?? p.carrierEta;
      return exp && p.receivedAt ? { id: p.id, days: Math.floor(p.receivedAt.getTime() / DAY) - Math.floor(exp.getTime() / DAY) } : null;
    }).filter((x): x is { id: string; days: number } => !!x);
    const lateOnes = late.filter((x) => x.days > 0);
    const arrivals = { measured: late.length, early: late.filter((x) => x.days < 0).length, onTime: late.filter((x) => x.days === 0).length, late: lateOnes.length, avgLateDays: mean(lateOnes.map((x) => x.days)), points: mean(late.map((x) => punctualityPoints(x.days))) };

    const mine = ratings.filter((r) => r.supplierId === id);
    const per = mine.map((r) => rowAverage(r)).filter((x): x is number => x != null);
    const avg = mean(per);
    const team = { count: per.length, avg, points: avg == null ? null : ((avg - 1) / 4) * 100 };

    const measuredLate = new Set(lateOnes.map((x) => x.id));
    const kinds = PROBLEMS.map((p) => ({ key: p.key as ProblemKey, count: mine.filter((r) => r.problems.includes(p.key)).length })).filter((k) => k.count);
    let serious = 0, other = 0;
    for (const r of mine) for (const k of r.problems) {
      const def = PROBLEMS.find((p) => p.key === k);
      if (!def) continue;
      if (def.serious) serious++;
      else if (!(k === "LATE" && measuredLate.has(r.supplierPoId))) other++;
    }
    const penalty = serious * REPORT_PENALTY.serious + other * REPORT_PENALTY.other;

    const parts = [arrivals.points, team.points].filter((x): x is number => x != null);
    let score: number | null = null, capped = false;
    if (parts.length || serious + other > 0) {
      // Half punctuality, half the team's rating; with only one of them, that one. Reports alone start from 70.
      const baseScore = parts.length ? mean(parts)! : 70;
      score = Math.max(0, Math.min(100, Math.round(baseScore - penalty)));
      if (serious > 0 && score > SERIOUS_CAP) { score = SERIOUS_CAP; capped = true; }
    }
    out.set(id, { score, arrivals, team, reports: { serious, other, penalty, kinds }, capped });
  }
  return out;
}

type T = (es: string, en: string) => string;
/** "Reputación 82 de 100 · Muy confiable" */
export const repText = (r: Reputation, t: T) => (r.score == null ? t("sin reputación todavía", "no reputation yet") : t(`reputación ${r.score} de 100 · ${repLevel(r.score).es.toLowerCase()}`, `reputation ${r.score} of 100 · ${repLevel(r.score).en.toLowerCase()}`));
/** The lines that explain a reputation, in the order of the sum. */
export function repWhy(r: Reputation, es: boolean): string[] {
  const out: string[] = [];
  const a = r.arrivals;
  if (a.measured) out.push(es
    ? `Puntualidad ${Math.round(a.points!)} de 100: de ${a.measured} compra${a.measured === 1 ? "" : "s"} medida${a.measured === 1 ? "" : "s"}, ${a.early} llegó antes, ${a.onTime} justo a tiempo y ${a.late} tarde${a.late ? ` (${scoreText(a.avgLateDays!, true)} días de atraso en promedio)` : ""}.`
    : `Punctuality ${Math.round(a.points!)} of 100: of ${a.measured} measured purchase${a.measured === 1 ? "" : "s"}, ${a.early} arrived early, ${a.onTime} on time and ${a.late} late${a.late ? ` (${scoreText(a.avgLateDays!, false)} days late on average)` : ""}.`);
  else out.push(es ? "Puntualidad: todavía no hay compras recibidas con fecha esperada." : "Punctuality: no purchases received with an expected date yet.");
  if (r.team.avg != null) out.push(es
    ? `Calificación del equipo ${Math.round(r.team.points!)} de 100: ${scoreText(r.team.avg, true)} de 5 en ${r.team.count} compra${r.team.count === 1 ? "" : "s"}.`
    : `Team rating ${Math.round(r.team.points!)} of 100: ${scoreText(r.team.avg, false)} of 5 on ${r.team.count} purchase${r.team.count === 1 ? "" : "s"}.`);
  else out.push(es ? "Calificación del equipo: nadie lo ha calificado todavía." : "Team rating: nobody has rated it yet.");
  if (r.reports.penalty) out.push(es
    ? `Reportes: −${r.reports.penalty} (${r.reports.serious} grave${r.reports.serious === 1 ? "" : "s"} × ${REPORT_PENALTY.serious}, ${r.reports.other} de otro tipo × ${REPORT_PENALTY.other}).`
    : `Reports: −${r.reports.penalty} (${r.reports.serious} serious × ${REPORT_PENALTY.serious}, ${r.reports.other} other × ${REPORT_PENALTY.other}).`);
  if (r.capped) out.push(es ? `Tiene un reporte de que mintió o dejó de responder: su reputación no pasa de ${SERIOUS_CAP}.` : `It has a report that it lied or stopped answering: its reputation never shows above ${SERIOUS_CAP}.`);
  return out;
}
