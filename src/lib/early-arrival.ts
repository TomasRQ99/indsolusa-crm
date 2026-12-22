// Aviso de llegada (owner, 2026-12-03): "we want a notification that is visible informing that we got the product
// earlier than expected so we can notify the client", and later the same day: "también quiero el aviso cuando llega
// justo a tiempo y cuando llega tarde". When a purchase order is received in full, SOLU compares the day with the date
// it was expected and marks it: early, on time or late. The notice stays visible (purchase order, the Need, the bell)
// until someone writes to the customer from SOLU, says they already told them, or says it is not needed.
// The same record feeds the supplier's reputation (supplier-reputation.ts): nobody has to rate punctuality by hand.
//
// SupplierPO.earlyDays keeps the result as whole days EARLY: positive = early, 0 = on time, negative = late,
// null = there was no expected date to compare with.
import { db } from "./db";

export type EarlyBasis = "ETA" | "CARRIER" | "DEADLINE";
export type ArrivalKind = "EARLY" | "ON_TIME" | "LATE";
const DAY = 86_400_000;
const dayOf = (d: Date) => Math.floor(d.getTime() / DAY);

/** The date the goods of a purchase were expected, and where that date comes from. The first one that exists. */
export function expectedArrival(spo: { eta: Date | null; carrierEta: Date | null }, shipmentEta: Date | null, neededBy: Date | null): { date: Date; basis: EarlyBasis } | null {
  if (spo.eta) return { date: spo.eta, basis: "ETA" };
  const carrier = shipmentEta ?? spo.carrierEta;
  if (carrier) return { date: carrier, basis: "CARRIER" };
  if (neededBy) return { date: neededBy, basis: "DEADLINE" };
  return null;
}
/** Whole days between the expected date and the day it arrived: positive = early, negative = late. */
export const daysEarly = (expected: Date, receivedAt: Date) => dayOf(expected) - dayOf(receivedAt);
export const arrivalKind = (earlyDays: number): ArrivalKind => (earlyDays > 0 ? "EARLY" : earlyDays < 0 ? "LATE" : "ON_TIME");

type T = (es: string, en: string) => string;
export const basisText = (b: string | null, t: T) => (b === "CARRIER" ? t("la fecha que dio el transportista", "the carrier's date") : b === "DEADLINE" ? t("la fecha para la que se necesitaba", "the date it was needed by") : t("la fecha esperada de la orden", "the order's expected date"));
/** "LLEGÓ 3 DÍAS ANTES DE LO ESPERADO" / "LLEGÓ JUSTO A TIEMPO" / "LLEGÓ 2 DÍAS TARDE", in the case given. */
export function arrivalTitle(earlyDays: number, t: T, upper = true): string {
  const n = Math.abs(earlyDays);
  const s = earlyDays > 0 ? t(`Llegó ${n} día${n === 1 ? "" : "s"} antes de lo esperado`, `Arrived ${n} day${n === 1 ? "" : "s"} earlier than expected`)
    : earlyDays < 0 ? t(`Llegó ${n} día${n === 1 ? "" : "s"} tarde`, `Arrived ${n} day${n === 1 ? "" : "s"} late`)
    : t("Llegó justo a tiempo", "Arrived right on time");
  return upper ? s.toUpperCase() : s;
}

/** Purchases received in full whose arrival nobody has dealt with yet (the customer told, or marked as not needed). */
export async function earlyArrivalsOpen(where: { dealId?: string; ownerIds?: string[] | null }) {
  const rows = await db.supplierPO.findMany({
    where: { earlyDays: { not: null }, earlyAckAt: null, cancelledAt: null, deal: { internal: false, ...(where.dealId ? { id: where.dealId } : {}), ...(where.ownerIds ? { ownerId: { in: where.ownerIds } } : {}) } },
    orderBy: { receivedAt: "desc" }, take: 20,
    select: { id: true, code: true, earlyDays: true, earlyExpected: true, earlyBasis: true, receivedAt: true, supplierId: true, supplier: { select: { name: true } }, deal: { select: { id: true, code: true, title: true, promisedDate: true, ownerId: true, account: { select: { name: true } } } } },
  });
  if (!rows.length) return [];
  // A customer already written to from SOLU about it no longer needs the notice.
  const mailed = await db.outboundMail.findMany({ where: { template: "EARLY", refKind: "SPO", refId: { in: rows.map((r) => r.id) }, status: { in: ["SENT", "UNCERTAIN"] } }, select: { refId: true } });
  const done = new Set(mailed.map((m) => m.refId));
  return rows.filter((r) => !done.has(r.id)).map((r) => ({ ...r, earlyDays: r.earlyDays! }));
}
