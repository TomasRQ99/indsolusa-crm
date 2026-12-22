// MI DÍA & MI SEMANA, Part 6 (owner's document §32): the reads behind «Camino de valor» on «Necesidades». Nothing is
// stored: every step is read from facts SOLU already keeps (the Need, its quotes, the customer's order, purchases,
// dispatches, deliveries, invoices and payments). The rules live in value-journey-rules.ts.
import { db } from "./db";
import { addDays, esagra, invoiceCash, today } from "./domain";
import { cardAsk } from "./journey";
import { confirmationOf } from "./cash-rules";
import { bogotaTime } from "./outlook";
import { dayOfInstant, ensureSeries } from "./week";
import { DEFAULT_MINUTES, familyOf, iso, weekStartOf } from "./week-rules";
import { sumMoney } from "./money";
import { askOf, daysSince, journeySums, needStep, type Ask, type JNeed, type JStage, type NeedFacts } from "./value-journey-rules";

/** A useful contact counts for «Contactar» this many days. */
export const CONTACT_DAYS = 30;
/** «Cobrado en 30 días» at the end of the journey. */
export const COLLECTED_DAYS = 30;

const latest = (xs: (Date | null | undefined)[]) => xs.reduce<Date | null>((m, x) => (x && (!m || x > m) ? x : m), null);

export type JourneyCard = JNeed & {
  code: string | null; title: string; account: { id: string; name: string }; owner: string; ownerId: string;
  esPct: number | null; nextMove: string | null; nextMoveDate: Date | null; waitingFor: string | null; won: boolean;
};

/** `mine`: only the viewer's Needs, explorations, future projects and contacts (the «Los míos» link of the page). */
export async function loadValueJourney(viewer: { id: string }, mine: boolean, now: Date = today()) {
  const own = mine ? { ownerId: viewer.id } : {};
  const since = addDays(now, -CONTACT_DAYS);
  const ws = weekStartOf(now), we = addDays(ws, 7);
  // The blocks of the viewer's weekly series, made the first time the week is looked at (as Mi semana and Hoy do).
  await ensureSeries(viewer, ws, now);
  const [deals, explorations, futures, contacts, collected, tasks] = await Promise.all([
    db.deal.findMany({
      where: { ...own, internal: false, closedAt: null, stage: { not: "LOST" } },
      orderBy: { updatedAt: "desc" },
      select: {
        id: true, code: true, title: true, stage: true, amount: true, supplierCost: true, freightCost: true, otherCosts: true, ownerId: true,
        desiredResult: true, locatedAt: true, sourcingNote: true, quoteSentAt: true, poAcceptedAt: true, createdAt: true,
        nextMove: true, nextMoveDate: true, waitingFor: true, waitingUntil: true, promisedDate: true, resultAchievedAt: true,
        account: { select: { id: true, name: true, requiresReceptionCode: true } }, owner: { select: { name: true } },
        items: { select: { qty: true, deliveryLines: { select: { qty: true } } } },
        quotes: { select: { status: true, presentedAt: true, decidedAt: true, createdAt: true, supplierCost: true, lines: { select: { unitPrice: true, unitCost: true } } } },
        customerPos: { select: { receivedAt: true } },
        supplierPos: { where: { cancelledAt: null }, select: { createdAt: true, confirmedAt: true, receivedAt: true } }, // a cancelled supplier order is kept for the record, never counted as bought
        stockLots: { where: { state: "COMMITTED" }, select: { id: true }, take: 1 },
        dispatchOrders: { where: { cancelledAt: null }, select: { dispatchedAt: true } },
        deliveries: { select: { deliveredAt: true, receptionCode: true, receptionAt: true } },
        invoices: {
          select: {
            amount: true, issuedAt: true, dueAt: true,
            applications: { select: { amount: true, payment: { select: { reconciledAt: true } } } },
            steps: { select: { kind: true, at: true, createdAt: true, reason: true } },
          },
        },
      },
    }),
    db.exploration.count({ where: { lifecycle: { not: "CLOSED" }, ...(mine ? { ownerId: viewer.id } : {}) } }),
    db.futureOpportunity.count({ where: { status: "OPEN", ...(mine ? { ownerId: viewer.id } : {}) } }),
    db.activity.findMany({
      where: { occurredAt: { gte: since }, valueKind: { not: null }, accountId: { not: null }, account: { internal: false }, ...(mine ? { userId: viewer.id } : {}) },
      select: { accountId: true, occurredAt: true, account: { select: { name: true } } },
      orderBy: { occurredAt: "desc" },
    }),
    db.paymentApplication.findMany({
      where: { payment: { receivedAt: { gte: addDays(now, -COLLECTED_DAYS) } }, invoice: { deal: { internal: false, ...own } } },
      select: { amount: true },
    }),
    db.task.findMany({
      where: { assigneeId: viewer.id, OR: [{ plannedFor: { gte: ws, lt: we } }, { scheduledAt: { gte: bogotaTime(ws, 0), lt: bogotaTime(we, 0) } }] },
      select: { plannedFor: true, scheduledAt: true, estimateMinutes: true, family: true, activity: true, unplanned: true, projectId: true, explorationId: true, accountId: true, deal: { select: { stage: true, poAcceptedAt: true } } },
    }),
  ]);

  // ---------- Each open Need at its step ----------
  const cards: JourneyCard[] = [];
  let cashN = 0, cashBalance = 0, cashOverdue = 0;
  for (const d of deals) {
    const amount = Number(d.amount);
    const ordered = d.items.reduce((s, it) => s + it.qty, 0);
    const deliveredQty = d.items.reduce((s, it) => s + it.deliveryLines.reduce((x, l) => x + l.qty, 0), 0);
    const delivered = ordered > 0 ? deliveredQty >= ordered : d.deliveries.length > 0;
    const cash = d.invoices.map((inv) => ({ inv, ...invoiceCash(inv) }));
    const invoicedSum = sumMoney(cash.map((c) => c.amount));
    const invoiced = cash.length > 0 && (amount <= 0 || invoicedSum >= amount - 0.5);
    const arrived = (d.supplierPos.length > 0 && d.supplierPos.every((p) => !!p.receivedAt)) || (d.supplierPos.length === 0 && d.stockLots.length > 0);
    const facts: NeedFacts = {
      result: !!d.desiredResult?.trim(),
      located: !!d.locatedAt || !!d.sourcingNote || Number(d.supplierCost) > 0 || d.supplierPos.length > 0,
      costed: Number(d.supplierCost) > 0 || d.quotes.some((q) => Number(q.supplierCost) > 0 || q.lines.some((l) => l.unitCost != null && Number(l.unitCost) > 0)),
      priced: d.quotes.some((q) => q.lines.some((l) => Number(l.unitPrice) > 0)),
      presented: !!d.quoteSentAt || d.quotes.some((q) => !!q.presentedAt) || d.stage === "NEGOTIATION",
      decided: d.customerPos.length > 0 || d.quotes.some((q) => q.status === "ACCEPTED") || !!d.poAcceptedAt || d.stage === "WON",
      poAccepted: !!d.poAcceptedAt || d.stage === "WON",
      bought: (d.supplierPos.length > 0 && d.supplierPos.every((p) => !!p.confirmedAt)) || d.stockLots.length > 0,
      arrived,
      // «Done» means all of it: something dispatched while part of the goods still travels keeps the Need at Transportar.
      dispatched: delivered || (arrived && d.dispatchOrders.some((o) => !!o.dispatchedAt)),
      delivered,
      receipt: delivered && (!d.account.requiresReceptionCode || d.deliveries.every((x) => !!x.receptionCode)),
      invoiced,
      confirmed: invoiced && cash.every((c) => c.balance <= 0.005 || confirmationOf(c.inv.steps).confirmed),
      collected: invoiced && cash.every((c) => c.balance <= 0.005),
    };
    const step = needStep(facts);
    if (step === "cobrada") continue;
    if (step === "caja") {
      cashN++;
      cashBalance = sumMoney([cashBalance, ...cash.map((c) => c.balance)]);
      cashOverdue += cash.filter((c) => c.balance > 0.005 && c.inv.dueAt < now).length;
      continue;
    }
    const last = latest([
      d.createdAt, d.locatedAt, d.quoteSentAt, d.poAcceptedAt,
      ...d.quotes.flatMap((q) => [q.createdAt, q.presentedAt, q.decidedAt]),
      ...d.customerPos.map((p) => p.receivedAt),
      ...d.supplierPos.flatMap((p) => [p.createdAt, p.confirmedAt, p.receivedAt]),
      ...d.dispatchOrders.map((o) => o.dispatchedAt),
      ...d.deliveries.flatMap((x) => [x.deliveredAt, x.receptionAt]),
      ...d.invoices.flatMap((inv) => [inv.issuedAt, ...inv.steps.map((s) => s.at)]),
    ].filter((x): x is Date => !!x && x <= addDays(now, 1)));
    const eg = Number(d.supplierCost) > 0 ? esagra(d) : null;
    cards.push({
      id: d.id, step, amount, esagara: eg ? eg.value : null, esPct: eg ? eg.pct : null,
      ask: askOf(cardAsk({ ...d, deliveries: d.deliveries.length }, now) as Ask, step), days: daysSince(last, new Date()),
      code: d.code, title: d.title, account: { id: d.account.id, name: d.account.name }, owner: d.owner.name, ownerId: d.ownerId,
      nextMove: d.nextMove, nextMoveDate: d.nextMoveDate, waitingFor: d.waitingFor, won: d.stage === "WON",
    });
  }

  // ---------- Contactar: customers with a useful contact and no open Need (whoever owns that Need) ----------
  const lastContact = new Map<string, { id: string; name: string; at: Date }>();
  for (const a of contacts) if (a.accountId && !lastContact.has(a.accountId)) lastContact.set(a.accountId, { id: a.accountId, name: a.account?.name ?? "—", at: a.occurredAt });
  const withNeed = lastContact.size
    ? new Set((await db.deal.findMany({ where: { accountId: { in: [...lastContact.keys()] }, internal: false, closedAt: null, stage: { not: "LOST" } }, select: { accountId: true }, distinct: ["accountId"] })).map((x) => x.accountId))
    : new Set<string>();
  const contacted = [...lastContact.values()].filter((a) => !withNeed.has(a.id));

  // ---------- The viewer's own week, by family (the same four kinds of work as the stages) ----------
  const week: Record<JStage, number> = { FUTURO: 0, CONVERTIR: 0, CUMPLIR: 0, CAJA: 0 };
  let weekTotal = 0;
  for (const k of tasks) {
    const day = k.scheduledAt ? dayOfInstant(k.scheduledAt) : k.plannedFor;
    if (!day || iso(day) < iso(ws) || iso(day) >= iso(we) || k.unplanned) continue;
    const m = k.estimateMinutes ?? DEFAULT_MINUTES;
    weekTotal += m;
    const f = familyOf({ family: k.family, activity: k.activity, deal: k.deal, hasProject: !!k.projectId, hasExploration: !!k.explorationId, hasAccount: !!k.accountId });
    if (f && f !== "RECURSOS") week[f] += m;
  }

  return {
    cards, sums: journeySums(cards),
    explorations, futures, usefulContacts: contacts.length, contacted,
    cash: { n: cashN, balance: cashBalance, overdue: cashOverdue, collected: sumMoney(collected.map((x) => x.amount)) },
    week, weekTotal,
  };
}

export type ValueJourney = Awaited<ReturnType<typeof loadValueJourney>>;
