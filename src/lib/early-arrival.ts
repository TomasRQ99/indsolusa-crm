// "Llegó antes de lo esperado" (owner, 2026-12-03): "we want a notification that is visible informing that we got the
// product earlier than expected so we can notify the client". When a purchase order is received in full before the
// date it was expected, SOLU marks it. The notice stays visible (purchase order, the Need, the bell) until someone
// writes to the customer from SOLU, says they already told them, or says it is not needed.
import { db } from "./db";

export type EarlyBasis = "ETA" | "CARRIER" | "DEADLINE";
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

type T = (es: string, en: string) => string;
export const basisText = (b: string | null, t: T) => (b === "CARRIER" ? t("la fecha que dio el transportista", "the carrier's date") : b === "DEADLINE" ? t("la fecha para la que se necesitaba", "the date it was needed by") : t("la fecha esperada de la orden", "the order's expected date"));

/** Purchases that arrived early and whose customer nobody has told yet, for the Needs this person follows. */
export async function earlyArrivalsOpen(where: { dealId?: string; ownerIds?: string[] | null }) {
  const rows = await db.supplierPO.findMany({
    where: { earlyDays: { gt: 0 }, earlyAckAt: null, deal: { internal: false, ...(where.dealId ? { id: where.dealId } : {}), ...(where.ownerIds ? { ownerId: { in: where.ownerIds } } : {}) } },
    orderBy: { receivedAt: "desc" }, take: 20,
    select: { id: true, code: true, earlyDays: true, earlyExpected: true, earlyBasis: true, receivedAt: true, supplier: { select: { name: true } }, deal: { select: { id: true, code: true, title: true, promisedDate: true, ownerId: true, account: { select: { name: true } } } } },
  });
  if (!rows.length) return [];
  // A customer already written to from SOLU about it no longer needs the notice.
  const mailed = await db.outboundMail.findMany({ where: { template: "EARLY", refKind: "SPO", refId: { in: rows.map((r) => r.id) }, status: { in: ["SENT", "UNCERTAIN"] } }, select: { refId: true } });
  const done = new Set(mailed.map((m) => m.refId));
  return rows.filter((r) => !done.has(r.id));
}
