import type { Lang } from "@prisma/client";
import { db } from "./db";
import { addDays, daysBetween, today } from "./domain";
import { isWorkingDay } from "./holidays";
import { bogotaTime } from "./outlook";
import { sumMoney } from "./money";
import { getFocusPolicy } from "./focus";
import type { DayView } from "./day";
import type { Week } from "./week";
import { activityOf, familyOf, FAMILIES, iso, type Family } from "./week-rules";
import { CLOSE_RULES, OUTCOMES, pickTomorrow, tallyDay, weekInsights, weeksBack, type Channel, type DayTally, type Insight, type MoveIn, type OutcomeKey, type Pace } from "./close-rules";

// MI CIERRE (owner's document «Mi Día & Mi Semana», §23–§27): «Mi cierre de hoy» and «Cierre de la semana», read from
// what SOLU already records. Nothing is typed again: the blocks and real time come from Mi día, the results from the
// Needs, quotes, orders, invoices and payments of the person. It is the person's own closing; leaders' views are a
// later part and read their own way.

const DAY = 864e5;
type Who = { id: string; lang: Lang; bufferPct: number };

/** A company day or a run of days, [from, to) as UTC-midnight days. Dates typed as a day (an invoice date, a delivery)
 *  are stored at UTC midnight; instants (a quote presented now) are real times. Each is read its own way, so both
 *  fall on the Bogotá day they belong to. */
export function period(from: Date, to: Date) {
  const query = { gte: from, lt: bogotaTime(to, 0) };
  const has = (d: Date | null | undefined) => {
    if (!d) return false;
    const t = d.getTime();
    if (t % DAY === 0) return t >= from.getTime() && t < to.getTime();
    return t >= bogotaTime(from, 0).getTime() && t < bogotaTime(to, 0).getTime();
  };
  return { query, has };
}

const nextWorkingDay = (from: Date) => { let d = addDays(from, 1), k = 0; while (!isWorkingDay(d) && k++ < 10) d = addDays(d, 1); return d; };

/** Everything that happened for the person (or the people) in [from, to), with the names a closing shows. */
export async function happenings(owner: string | string[], from: Date, to: Date) {
  const { query: r, has } = period(from, to);
  const ownerId = Array.isArray(owner) ? { in: owner } : owner;
  const own = { ownerId };
  const acc = { select: { name: true } } as const;
  const [deals, contacts, visits, futures, presented, presentations, decided, pos, spoSent, spoConfirmed, deliveries, dispatches, invoices, applications, promises] = await Promise.all([
    db.deal.findMany({ where: { createdAt: r, ...own, desiredResult: { not: null } }, select: { id: true, code: true, title: true, createdAt: true, account: acc } }),
    db.activity.findMany({ where: { occurredAt: r, valueKind: { not: null }, userId: ownerId }, select: { id: true, occurredAt: true } }),
    db.visitPlan.findMany({ where: { happenedAt: r, status: "DONE", ...own }, select: { id: true, happenedAt: true, account: acc } }),
    db.futureOpportunity.findMany({ where: { createdAt: r, ownerId }, select: { id: true, createdAt: true, account: acc } }),
    db.quote.findMany({ where: { presentedAt: r, status: { not: "DRAFT" }, deal: own }, select: { id: true, number: true, rev: true, presentedAt: true, deal: { select: { id: true, code: true, account: acc } } } }),
    db.presentationRecord.findMany({ where: { at: r, case: { deal: own } }, select: { id: true, at: true, case: { select: { deal: { select: { id: true, code: true, account: acc } } } } } }),
    db.quote.findMany({ where: { decidedAt: r, status: { in: ["ACCEPTED", "DECLINED"] }, deal: own }, select: { id: true, number: true, rev: true, status: true, decidedAt: true, protSale: true, protEsagra: true, deal: { select: { id: true, code: true, account: acc } } } }),
    db.customerPO.findMany({ where: { receivedAt: r, deal: own }, select: { id: true, number: true, receivedAt: true, deal: { select: { id: true, code: true, account: acc } } } }),
    db.supplierPO.findMany({ where: { sentAt: r, deal: own }, select: { id: true, code: true, sentAt: true, deal: { select: { id: true, code: true, account: acc } } } }),
    db.supplierPO.findMany({ where: { confirmedAt: r, deal: own }, select: { id: true, code: true, confirmedAt: true, deal: { select: { id: true, code: true, account: acc } } } }),
    db.delivery.findMany({ where: { deliveredAt: r, deal: own }, select: { id: true, code: true, deliveredAt: true, deal: { select: { id: true, code: true, account: acc } } } }),
    db.dispatchOrder.findMany({ where: { dispatchedAt: r, deal: own }, select: { id: true, code: true, dispatchedAt: true, deal: { select: { id: true, code: true, account: acc } } } }),
    db.invoice.findMany({ where: { issuedAt: r, deal: own }, select: { id: true, number: true, amount: true, issuedAt: true, account: acc } }),
    db.paymentApplication.findMany({ where: { payment: { receivedAt: r }, invoice: { deal: own } }, select: { id: true, amount: true, payment: { select: { receivedAt: true } }, invoice: { select: { number: true, account: acc } } } }),
    db.paymentPromise.findMany({ where: { createdAt: r, invoice: { deal: own } }, select: { id: true, createdAt: true, amount: true, invoice: { select: { number: true, account: acc } } } }),
  ]);
  const D = {
    needs: deals.filter((x) => has(x.createdAt)),
    contacts: contacts.filter((x) => has(x.occurredAt)).length,
    visits: visits.filter((x) => has(x.happenedAt)),
    futures: futures.filter((x) => has(x.createdAt)),
    presented: presented.filter((x) => has(x.presentedAt)),
    presentations: presentations.filter((x) => has(x.at)),
    decided: decided.filter((x) => has(x.decidedAt)),
    pos: pos.filter((x) => has(x.receivedAt)),
    spoSent: spoSent.filter((x) => has(x.sentAt)),
    spoConfirmed: spoConfirmed.filter((x) => has(x.confirmedAt)),
    deliveries: deliveries.filter((x) => has(x.deliveredAt)),
    dispatches: dispatches.filter((x) => has(x.dispatchedAt)),
    invoices: invoices.filter((x) => has(x.issuedAt)),
    applications: applications.filter((x) => has(x.payment.receivedAt)),
    promises: promises.filter((x) => has(x.createdAt)),
  };
  const won = D.decided.filter((q) => q.status === "ACCEPTED");
  const counts: Record<OutcomeKey, number> = {
    needs: D.needs.length, proposals: D.presented.length, presentations: D.presentations.length, decisions: D.decided.length, won: won.length,
    esagara: sumMoney(won.map((q) => q.protEsagra ?? 0)), deliveries: D.deliveries.length,
    invoiced: sumMoney(D.invoices.map((x) => x.amount)), collected: sumMoney(D.applications.map((x) => x.amount)),
  };
  return { ...D, won, sale: sumMoney(won.map((q) => q.protSale ?? 0)), counts };
}
type Happened = Awaited<ReturnType<typeof happenings>>;

/** Real minutes told in [from, to) by family, and per block (with its activity). */
async function realTime(userId: string, from: Date, to: Date) {
  const entries = await db.workEntry.findMany({
    where: { userId, kind: "TIME", day: { gte: from, lt: to } },
    select: { minutes: true, taskId: true, task: { select: { family: true, activity: true, unplanned: true, projectId: true, explorationId: true, accountId: true, deal: { select: { stage: true, poAcceptedAt: true } } } } },
  });
  const byFamily = Object.fromEntries(FAMILIES.map((f) => [f, 0])) as Record<Family, number>;
  const byTask = new Map<string, { minutes: number; activity: string | null }>();
  let total = 0, unplanned = 0, none = 0;
  for (const e of entries) {
    const m = e.minutes ?? 0;
    if (!m) continue;
    total += m;
    if (e.task.unplanned) unplanned += m;
    const f = familyOf({ family: e.task.family, activity: e.task.activity, deal: e.task.deal, hasProject: !!e.task.projectId, hasExploration: !!e.task.explorationId, hasAccount: !!e.task.accountId });
    if (f) byFamily[f] += m; else none += m;
    const t = byTask.get(e.taskId) ?? { minutes: 0, activity: e.task.activity };
    t.minutes += m;
    byTask.set(e.taskId, t);
  }
  return { byFamily, byTask, total, unplanned, none };
}

const names = (xs: (string | null | undefined)[], max = 3) => {
  const u = [...new Set(xs.filter((x): x is string => !!x))];
  return u.length ? `${u.slice(0, max).join(", ")}${u.length > max ? ` +${u.length - max}` : ""}` : "";
};

export type Fact = { text: string; href?: string };
export type CloseArea = { key: Family; blocks: number; minutes: number; facts: Fact[] };

/** The facts of each family for a closing, in the person's language. */
function areasOf(h: Happened, es: boolean, money: (v: number) => string) {
  const t = (a: string, b: string) => (es ? a : b);
  const pl = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const F: Record<Exclude<Family, "RECURSOS">, Fact[]> = { FUTURO: [], CONVERTIR: [], CUMPLIR: [], CAJA: [] };
  if (h.needs.length) F.FUTURO.push({ text: `${t(pl(h.needs.length, "Necesidad nueva", "Necesidades nuevas"), pl(h.needs.length, "new Need", "new Needs"))}: ${names(h.needs.map((d) => [d.code, d.account.name].filter(Boolean).join(" · ")))}`, href: h.needs.length === 1 ? `/deals/${h.needs[0].id}` : undefined });
  if (h.contacts) F.FUTURO.push({ text: t(pl(h.contacts, "contacto útil registrado", "contactos útiles registrados"), pl(h.contacts, "useful contact on record", "useful contacts on record")) });
  if (h.visits.length) F.FUTURO.push({ text: `${t(pl(h.visits.length, "visita realizada", "visitas realizadas"), pl(h.visits.length, "visit made", "visits made"))}: ${names(h.visits.map((v) => v.account.name))}` });
  if (h.futures.length) F.FUTURO.push({ text: `${t(pl(h.futures.length, "proyecto futuro anotado", "proyectos futuros anotados"), pl(h.futures.length, "future project noted", "future projects noted"))}${names(h.futures.map((x) => x.account?.name)) ? `: ${names(h.futures.map((x) => x.account?.name))}` : ""}` });

  if (h.presented.length) F.CONVERTIR.push({ text: `${t(pl(h.presented.length, "propuesta enviada", "propuestas enviadas"), pl(h.presented.length, "proposal sent", "proposals sent"))}: ${names(h.presented.map((q) => q.deal.account.name))}` });
  if (h.presentations.length) F.CONVERTIR.push({ text: `${t(pl(h.presentations.length, "presentación", "presentaciones"), pl(h.presentations.length, "presentation", "presentations"))}: ${names(h.presentations.map((p) => p.case.deal.account.name))}` });
  if (h.won.length) F.CONVERTIR.push({ text: t(`${pl(h.won.length, "negocio ganado", "negocios ganados")}: ${names(h.won.map((q) => q.deal.account.name))} · venta ${money(h.sale)} · Eságara ${money(h.counts.esagara)}`, `${pl(h.won.length, "deal won", "deals won")}: ${names(h.won.map((q) => q.deal.account.name))} · sale ${money(h.sale)} · Eságara ${money(h.counts.esagara)}`) });
  const lost = h.decided.length - h.won.length;
  if (lost > 0) F.CONVERTIR.push({ text: t(`${pl(lost, "decisión en «no»", "decisiones en «no»")}: ${names(h.decided.filter((q) => q.status === "DECLINED").map((q) => q.deal.account.name))}. Lo que aprendiste también cuenta.`, `${pl(lost, "decision was «no»", "decisions were «no»")}: ${names(h.decided.filter((q) => q.status === "DECLINED").map((q) => q.deal.account.name))}. What you learned counts too.`) });
  if (h.pos.length) F.CONVERTIR.push({ text: `${t(pl(h.pos.length, "orden de compra del cliente recibida", "órdenes de compra del cliente recibidas"), pl(h.pos.length, "customer purchase order received", "customer purchase orders received"))}: ${names(h.pos.map((p) => p.deal.account.name))}` });

  if (h.spoSent.length) F.CUMPLIR.push({ text: `${t(pl(h.spoSent.length, "pedido enviado al proveedor", "pedidos enviados a proveedores"), pl(h.spoSent.length, "order sent to the supplier", "orders sent to suppliers"))}: ${names(h.spoSent.map((p) => p.deal.code ?? p.code))}` });
  if (h.spoConfirmed.length) F.CUMPLIR.push({ text: `${t(pl(h.spoConfirmed.length, "pedido confirmado por el proveedor", "pedidos confirmados por proveedores"), pl(h.spoConfirmed.length, "order confirmed by the supplier", "orders confirmed by suppliers"))}: ${names(h.spoConfirmed.map((p) => p.deal.code ?? p.code))}` });
  if (h.dispatches.length) F.CUMPLIR.push({ text: `${t(pl(h.dispatches.length, "despacho", "despachos"), pl(h.dispatches.length, "dispatch", "dispatches"))}: ${names(h.dispatches.map((d) => d.deal.account.name))}` });
  if (h.deliveries.length) F.CUMPLIR.push({ text: `${t(pl(h.deliveries.length, "entrega al cliente", "entregas a clientes"), pl(h.deliveries.length, "delivery to the customer", "deliveries to customers"))}: ${names(h.deliveries.map((d) => d.deal.account.name))}` });

  if (h.invoices.length) F.CAJA.push({ text: t(`${pl(h.invoices.length, "factura emitida", "facturas emitidas")} · ${money(h.counts.invoiced)}`, `${pl(h.invoices.length, "invoice issued", "invoices issued")} · ${money(h.counts.invoiced)}`) });
  if (h.applications.length) F.CAJA.push({ text: t(`Recaudo · ${money(h.counts.collected)}: ${names(h.applications.map((a) => a.invoice.account.name))}`, `Collected · ${money(h.counts.collected)}: ${names(h.applications.map((a) => a.invoice.account.name))}`) });
  if (h.promises.length) F.CAJA.push({ text: `${t(pl(h.promises.length, "fecha de pago acordada", "fechas de pago acordadas"), pl(h.promises.length, "payment date agreed", "payment dates agreed"))}: ${names(h.promises.map((p) => p.invoice.account.name))}` });
  return F;
}

// ---------- «Mi cierre de hoy» (document §23–§24) ----------

export type PendingRow = { id: string; title: string; start: number | null; minutes: number; family: Family | null; href: string | null; code: string | null };
export type DayClose = {
  date: string; closeTime: string; /** the closing is ready: a working day at or after the closing hour */ ready: boolean; working: boolean;
  closed: { at: string; note: string | null; via: string | null } | null;
  tally: DayTally; areas: CloseArea[]; other: { blocks: number; minutes: number };
  pending: PendingRow[]; risks: { key: string; title: string; detail: string; href: string | null }[];
  tomorrow: { date: string; weekStart: string; moves: (MoveIn & { taskId?: string })[] };
  /** the last working day of the week: the closing of the week is offered */ weekEnds: boolean;
};

/** The reads of «Mi cierre de hoy» that do not need the week. Hoy starts them together with its own reads, so the
 *  closing adds no waiting of its own to the page. */
function dayCloseReads(userId: string, dayIso: string) {
  const date = new Date(`${dayIso}T00:00:00Z`);
  return Promise.all([
    happenings(userId, date, addDays(date, 1)),
    realTime(userId, date, addDays(date, 1)),
    db.workEntry.findMany({ where: { userId, kind: "MOVE", day: date }, select: { taskId: true, task: { select: { plannedFor: true, scheduledAt: true, unplanned: true } } } }),
    db.workClose.findUnique({ where: { userId_kind_day: { userId, kind: "DAY", day: date } } }),
    getFocusPolicy(),
  ]);
}
export type EarlyClose = { day: string; reads: ReturnType<typeof dayCloseReads> };
/** Starts the closing's reads for a day; hand the result to dayClose. */
export function startDayClose(userId: string, dayIso: string): EarlyClose {
  const reads = dayCloseReads(userId, dayIso);
  reads.catch(() => undefined); // a failure is met again (and handled) where dayClose awaits it
  return { day: dayIso, reads };
}

/** «Mi cierre de hoy», from the week and the day «Hoy» already read (and the reads started early, when they are for that day). */
export async function dayClose(user: Who, week: Week, day: DayView, money: (v: number) => string, early?: EarlyClose): Promise<DayClose> {
  const es = user.lang === "ES";
  const date = new Date(`${day.date}T00:00:00Z`);
  const next = nextWorkingDay(date);
  const nextIso = iso(next);
  const [[h, real, moves, closed, policy], later] = await Promise.all([
    early && early.day === day.date ? early.reads : dayCloseReads(user.id, day.date),
    // The next working day falls in another week (Friday → Monday): its blocks are not in this week.
    next >= addDays(new Date(`${week.start}T00:00:00Z`), 7)
      ? db.task.findMany({ where: { assigneeId: user.id, status: "OPEN", OR: [{ plannedFor: next, scheduledAt: null }, { scheduledAt: { gte: bogotaTime(next, 0), lt: bogotaTime(addDays(next, 1), 0) } }] }, select: { id: true, title: true, scheduledAt: true, family: true, activity: true, refHref: true, projectId: true, explorationId: true, accountId: true, deal: { select: { id: true, stage: true, poAcceptedAt: true } } }, take: 30 })
      : Promise.resolve(null),
  ]);
  // A block moved away from today counts as planned today and as rescheduled; one moved to another hour of today does not.
  const onToday = new Set(day.blocks.map((b) => b.id));
  const movedAway = new Set(moves.filter((m) => !onToday.has(m.taskId) && !m.task.unplanned).map((m) => m.taskId)).size;
  const tally = tallyDay(day.blocks, movedAway, day.real);
  const facts = areasOf(h, es, money);
  const closedBy = (f: Family) => day.blocks.filter((b) => b.done && b.family === f && b.result !== "UNNEEDED").length;
  const areas: CloseArea[] = (["FUTURO", "CONVERTIR", "CUMPLIR", "CAJA"] as const).map((k) => ({ key: k, blocks: closedBy(k), minutes: real.byFamily[k], facts: facts[k] }));
  const other = { blocks: closedBy("RECURSOS") + day.blocks.filter((b) => b.done && !b.family && b.result !== "UNNEEDED").length, minutes: real.byFamily.RECURSOS + real.none };

  const pending: PendingRow[] = day.blocks.filter((b) => !b.done && !b.unplanned).map((b) => ({ id: b.id, title: b.title, start: b.start, minutes: b.minutes, family: b.family, href: b.href, code: b.dealCode ?? b.refLabel }));
  // What puts a result at risk today and has no block yet.
  const risks = week.suggestions.filter((s) => s.tone === "risk" && (s.in == null || s.in <= 0)).slice(0, 3).map((s) => ({ key: s.key, title: s.title, detail: s.detail, href: s.href || null }));

  const gap = daysBetween(date, next);
  const nextBlocks = later
    ? later.map((k) => ({ id: k.id, title: k.title, start: k.scheduledAt ? Math.round((k.scheduledAt.getTime() - bogotaTime(next, 0).getTime()) / 60000) : null, family: familyOf({ family: k.family, activity: k.activity, deal: k.deal, hasProject: !!k.projectId, hasExploration: !!k.explorationId, hasAccount: !!k.accountId }), href: k.refHref ?? (k.deal ? `/deals/${k.deal.id}` : null) }))
    : week.blocks.filter((b) => b.day === nextIso && !b.done).map((b) => ({ id: b.id, title: b.title, start: b.start, family: b.family, href: b.href }));
  const blockMoves: (MoveIn & { taskId?: string })[] = nextBlocks.map((b) => ({ key: `block:${b.id}`, kind: "block", title: b.title, detail: "", family: b.family, tone: "info", in: gap, start: b.start, href: b.href, taskId: b.id }));
  const pendingIds = new Set(pending.map((p) => `task:${p.id}`));
  const sugMoves: MoveIn[] = week.suggestions.filter((s) => !pendingIds.has(s.key) && !risks.some((r) => r.key === s.key)).map((s) => ({ key: s.key, kind: "sug", title: s.title, detail: s.detail, family: s.family, tone: s.tone, in: s.in, start: null, href: s.href || null }));
  const tomorrow = { date: nextIso, weekStart: iso(new Date(next.getTime() - ((next.getUTCDay() + 6) % 7) * DAY)), moves: pickTomorrow(blockMoves, sugMoves, gap) };

  const [hh, mm] = policy.value.closeTime.split(":").map(Number);
  const working = !day.off && isWorkingDay(date);
  const ready = working && day.nowMin != null && day.nowMin >= hh * 60 + (mm || 0);
  return {
    date: day.date, closeTime: policy.value.closeTime, ready, working,
    closed: closed ? { at: closed.closedAt.toISOString(), note: closed.note, via: closed.noteVia } : null,
    tally, areas, other, pending, risks, tomorrow, weekEnds: tomorrow.weekStart !== week.start,
  };
}

/** For the bell: the closing of today is ready (a working day, past the closing hour, with blocks planned) and the
 *  person has not closed the day yet. No email, no pop-up: one line in the bell. */
export async function closeReadyFor(userId: string, now: Date = new Date()): Promise<boolean> {
  const day = today();
  if (!isWorkingDay(day)) return false;
  const policy = await getFocusPolicy();
  const [hh, mm] = policy.value.closeTime.split(":").map(Number);
  if ((now.getTime() - bogotaTime(day, 0).getTime()) / 60000 < hh * 60 + (mm || 0)) return false;
  const [closed, blocks] = await Promise.all([
    db.workClose.count({ where: { userId, kind: "DAY", day } }),
    db.task.count({ where: { assigneeId: userId, unplanned: false, OR: [{ plannedFor: day, scheduledAt: null }, { scheduledAt: { gte: bogotaTime(day, 0), lt: bogotaTime(addDays(day, 1), 0) } }] } }),
  ]);
  return closed === 0 && blocks > 0;
}

// ---------- «Cierre de la semana» (document §25–§27) ----------

export type WeekClose = {
  start: string; end: string; isCurrent: boolean; past: boolean;
  plannedBy: Record<Family, number>; realBy: Record<Family, number>; realTotal: number; plannedTotal: number; unplannedReal: number; realNone: number;
  outcomes: Record<OutcomeKey, number>; avg: Record<OutcomeKey, number> | null; weeksBack: number;
  executed: number; planned: number; moved: number;
  insights: Insight[];
  notes: { day: string; note: string; via: string | null }[];
  closed: { at: string; note: string | null; via: string | null } | null;
};

/** The channel each contact came through, and whether a new Need of the same customer followed within 14 days. */
async function channels(userId: string, now: Date): Promise<Channel[]> {
  const R = CLOSE_RULES;
  const from = addDays(now, -(R.channelDays + R.needAfterDays)), to = addDays(now, -R.needAfterDays);
  const [acts, deals] = await Promise.all([
    db.activity.findMany({ where: { userId, accountId: { not: null }, type: { in: ["MEETING", "CALL", "EMAIL"] }, occurredAt: { gte: from, lt: to } }, select: { type: true, source: true, accountId: true, occurredAt: true }, take: 3000 }),
    db.deal.findMany({ where: { ownerId: userId, desiredResult: { not: null }, createdAt: { gte: from, lt: addDays(to, R.needAfterDays) } }, select: { accountId: true, createdAt: true } }),
  ]);
  const needsBy = new Map<string, Date[]>();
  for (const d of deals) needsBy.set(d.accountId, [...(needsBy.get(d.accountId) ?? []), d.createdAt]);
  const out: Record<Channel["key"], Channel> = { visitas: { key: "visitas", contacts: 0, needs: 0 }, reuniones: { key: "reuniones", contacts: 0, needs: 0 }, llamadas: { key: "llamadas", contacts: 0, needs: 0 }, correos: { key: "correos", contacts: 0, needs: 0 } };
  for (const a of acts) {
    const k: Channel["key"] = a.type === "CALL" ? "llamadas" : a.type === "EMAIL" ? "correos" : a.source === "Visita" ? "visitas" : "reuniones";
    out[k].contacts++;
    const limit = a.occurredAt.getTime() + R.needAfterDays * DAY;
    if ((needsBy.get(a.accountId!) ?? []).some((d) => d.getTime() >= a.occurredAt.getTime() && d.getTime() <= limit)) out[k].needs++;
  }
  return Object.values(out);
}

/** Real minutes per block of each activity: this week against the weeks before. */
function paceOf(now: Map<string, { minutes: number; activity: string | null }>, before: Map<string, { minutes: number; activity: string | null }>): Pace[] {
  const by = (m: typeof now) => {
    const o = new Map<string, { minutes: number; blocks: number }>();
    for (const t of m.values()) { if (!t.activity || !activityOf(t.activity)) continue; const x = o.get(t.activity) ?? { minutes: 0, blocks: 0 }; x.minutes += t.minutes; x.blocks++; o.set(t.activity, x); }
    return o;
  };
  const a = by(now), b = by(before);
  return [...a.entries()].map(([key, x]) => {
    const y = b.get(key), act = activityOf(key)!;
    return { key, es: act.es, en: act.en, now: x.minutes / x.blocks, nowBlocks: x.blocks, before: y ? y.minutes / y.blocks : 0, beforeBlocks: y?.blocks ?? 0 };
  });
}

/** `joined`: when the person started in SOLU, so a newer person's average uses only their own weeks. */
export async function weekClose(user: Who, week: Week, now: Date, joined: Date): Promise<WeekClose> {
  const start = new Date(`${week.start}T00:00:00Z`), end = addDays(start, 7);
  const back = weeksBack(start, joined);
  const histFrom = addDays(start, -7 * back);
  const [h, real, hist, histReal, moves, dayCloses, closed, chans] = await Promise.all([
    happenings(user.id, start, end),
    realTime(user.id, start, end),
    back > 0 ? happenings(user.id, histFrom, start) : Promise.resolve(null),
    back > 0 ? realTime(user.id, histFrom, start) : Promise.resolve(null),
    db.workEntry.findMany({ where: { userId: user.id, kind: "MOVE", day: { gte: start, lt: end } }, select: { taskId: true } }),
    db.workClose.findMany({ where: { userId: user.id, kind: "DAY", day: { gte: start, lt: end }, note: { not: null } }, orderBy: { day: "asc" }, select: { day: true, note: true, noteVia: true } }),
    db.workClose.findUnique({ where: { userId_kind_day: { userId: user.id, kind: "WEEK", day: start } } }),
    channels(user.id, now),
  ]);
  const avg = hist ? (Object.fromEntries(OUTCOMES.map((k) => [k, hist.counts[k] / back])) as Record<OutcomeKey, number>) : null;
  const plannedBy = Object.fromEntries(FAMILIES.map((f) => [f, week.byFamily[f]])) as Record<Family, number>;
  const moved = new Set(moves.map((m) => m.taskId)).size;
  const plannedBlocks = week.blocks.filter((b) => !b.unplanned);
  // A block moved out of the week still counts as planned in it; one moved inside the week is already there.
  const inWeek = new Set(week.blocks.map((b) => b.id));
  const movedOut = new Set(moves.filter((m) => !inWeek.has(m.taskId)).map((m) => m.taskId)).size;
  const insights = weekInsights({
    plannedBy, realBy: real.byFamily, realTotal: real.total, unplannedReal: real.unplanned, bufferPct: user.bufferPct, moved,
    outcomes: h.counts, avg, pace: paceOf(real.byTask, histReal?.byTask ?? new Map()), channels: chans,
  });
  return {
    start: week.start, end: week.end, isCurrent: week.isCurrent, past: end <= now,
    plannedBy, realBy: real.byFamily, realTotal: real.total, plannedTotal: FAMILIES.reduce((s, f) => s + plannedBy[f], 0) + week.byFamily.NONE, unplannedReal: real.unplanned, realNone: real.none,
    outcomes: h.counts, avg, weeksBack: back,
    executed: plannedBlocks.filter((b) => b.done && b.result !== "UNNEEDED").length, planned: plannedBlocks.length + movedOut, moved,
    insights,
    notes: dayCloses.map((c) => ({ day: iso(c.day), note: c.note!, via: c.noteVia })),
    closed: closed ? { at: closed.closedAt.toISOString(), note: closed.note, via: closed.noteVia } : null,
  };
}
