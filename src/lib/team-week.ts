import type { Role } from "@prisma/client";
import { db } from "./db";
import { addDays, invoiceCash, invoiceCashInclude, today } from "./domain";
import { isHoliday, isWorkingDay } from "./holidays";
import { absentOn } from "./admin-rules";
import { bogotaTime, listEvents, type OutlookEvent } from "./outlook";
import { focusItems, focusViews, getFocusPolicy } from "./focus";
import { isGerencia, WORK_ROLES } from "./permissions";
import { reportIdsOf } from "./team-store";
import { dayOfInstant, ensureSeries } from "./week";
import { dayCapacity, DEFAULT_MINUTES, familyOf, iso, weekLoad } from "./week-rules";
import { happenings } from "./my-close";
import { OUTCOMES, type OutcomeKey } from "./close-rules";
import { sumMoney } from "./money";
import {
  activityRows, automationInsights, emptyFam, teamFlags, teamTotals, TEAM_RULES,
  type FamMinutes, type PersonLoad, type TimeEntry, type TopDeal, type Waste,
} from "./team-week-rules";

// MI DÍA & MI SEMANA, Part 5 (owner's document §28–§31). Reads for three views:
//  · «Semana de mi equipo» (the leader, §28): how each person's week is planned, never what is in it;
//  · «Función comercial» (the Director, §29): the commercial function's week, in totals;
//  · «Organización» (Gerencia, §30–§31): where the organisation's time went in a month and what SOLU could automate.
// Nothing is typed again: it is the same blocks, capacity and real time each person keeps in Mi semana and Mi día.

const MIN = 60000;
const PERSON = { id: true, name: true, email: true, role: true, workdayMinutes: true, bufferPct: true, outlookConnectedAt: true } as const;
type Person = { id: string; name: string; email: string; role: Role; workdayMinutes: number; bufferPct: number; outlookConnectedAt: Date | null };

/** The roles of the commercial function (the commercial and operations negotiators and their Director). */
export const COMMERCIAL_ROLES: Role[] = ["DIRECTOR_COMERCIAL", "NEGOCIADOR_COMERCIAL", "NEGOCIADOR_OPERATIVO"];

/** A few people at a time: each person's week asks the database (and Outlook) several things. */
async function mapLimit<T, R>(xs: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(xs.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, xs.length) }, async () => { while (next < xs.length) { const j = next++; out[j] = await f(xs[j]); } }));
  return out;
}

export type TeamScope = { kind: "leader" | "director" | "gerencia"; ids: string[] };
/** Whose week the viewer may see in «Semana de mi equipo»: the people they accompany (formal leader or team leader);
 *  the Director also every person of the commercial roles; Gerencia every person who works in SOLU. Never themselves. */
export async function teamScope(viewer: { id: string; role: Role }): Promise<TeamScope> {
  const led = await reportIdsOf(viewer.id);
  if (isGerencia(viewer) || viewer.role === "DIRECTOR_COMERCIAL") {
    const roles = isGerencia(viewer) ? WORK_ROLES : COMMERCIAL_ROLES;
    const all = await db.user.findMany({ where: { active: true, role: { in: roles }, id: { not: viewer.id } }, select: { id: true } });
    return { kind: isGerencia(viewer) ? "gerencia" : "director", ids: [...new Set([...led, ...all.map((u) => u.id)])] };
  }
  return { kind: "leader", ids: led };
}

/** One person's week, read the way Mi semana reads it: working days, holidays, approved absences, Outlook meetings
 *  and project meetings take capacity; blocks are planned time. Only totals leave this function. */
async function personLoad(p: Person, weekStart: Date, now: Date): Promise<{ load: PersonLoad; dealMinutes: Map<string, number> }> {
  await ensureSeries(p, weekStart, now);
  const weekEnd = addDays(weekStart, 7), lastDay = addDays(weekStart, 6);
  const inWeek = { OR: [{ plannedFor: { gte: weekStart, lt: weekEnd } }, { scheduledAt: { gte: bogotaTime(weekStart, 0), lt: bogotaTime(weekEnd, 0) } }] };
  const [tasks, away, seats, led, cal] = await Promise.all([
    db.task.findMany({ where: { assigneeId: p.id, ...inWeek }, select: { plannedFor: true, scheduledAt: true, estimateMinutes: true, family: true, activity: true, unplanned: true, outlookEventId: true, dealId: true, projectId: true, explorationId: true, accountId: true, deal: { select: { stage: true, poAcceptedAt: true } } } }),
    db.absenceRecord.findMany({ where: { userId: p.id, status: "APPROVED", startsOn: { lte: lastDay }, endsOn: { gte: weekStart } }, select: { status: true, startsOn: true, endsOn: true } }),
    db.projectMember.findMany({ where: { userId: p.id, how: { not: "INVITED" }, project: { kind: "PROJECT", closedAt: null } }, select: { projectId: true } }),
    db.project.findMany({ where: { kind: "PROJECT", closedAt: null, OR: [{ leadId: p.id }, { createdById: p.id }] }, select: { id: true } }),
    // Meetings only take capacity: their subject never leaves this function.
    p.outlookConnectedAt
      ? listEvents(p.email, bogotaTime(weekStart, 0), bogotaTime(weekEnd, 0)).then((events) => ({ events, state: "read" as const }), () => ({ events: [] as OutlookEvent[], state: "failed" as const }))
      : Promise.resolve({ events: [] as OutlookEvent[], state: "off" as const }),
  ]);
  const projectIds = [...new Set([...seats.map((s) => s.projectId), ...led.map((x) => x.id)])];
  const dates = projectIds.length ? await db.projectDate.findMany({ where: { projectId: { in: projectIds }, doneAt: null, day: { gte: weekStart, lt: weekEnd } }, select: { day: true, time: true, minutes: true } }) : [];

  const blocks = tasks
    .map((k) => ({
      day: iso(k.scheduledAt ? dayOfInstant(k.scheduledAt) : k.plannedFor!), minutes: k.estimateMinutes ?? DEFAULT_MINUTES, unplanned: k.unplanned, dealId: k.dealId,
      family: familyOf({ family: k.family, activity: k.activity, deal: k.deal, hasProject: !!k.projectId, hasExploration: !!k.explorationId, hasAccount: !!k.accountId }),
    }))
    .filter((b) => b.day >= iso(weekStart) && b.day < iso(weekEnd));
  const mine = new Set(tasks.map((k) => k.outlookEventId).filter(Boolean));
  const fixed: { day: string; start: number; minutes: number }[] = [];
  for (const e of cal.events) {
    if (e.fromSolu || mine.has(e.id) || e.showAs === "free" || e.isAllDay) continue;
    const day = dayOfInstant(e.start);
    if (day < weekStart || day >= weekEnd) continue;
    const start = Math.round((e.start.getTime() - bogotaTime(day, 0).getTime()) / MIN);
    fixed.push({ day: iso(day), start, minutes: Math.max(15, Math.min(24 * 60 - start, Math.round((e.end.getTime() - e.start.getTime()) / MIN))) });
  }
  for (const d of dates) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(d.time ?? "");
    if (m) fixed.push({ day: iso(d.day), start: Number(m[1]) * 60 + Number(m[2]), minutes: d.minutes });
  }
  const days: { workday: number; fixed: number; available: number; scheduled: number }[] = [];
  let awayDays = 0;
  for (let k = 0; k < 7; k++) {
    const date = addDays(weekStart, k), key = iso(date);
    const weekend = date.getUTCDay() === 0 || date.getUTCDay() === 6;
    const absent = !weekend && !isHoliday(date) && absentOn(away, date);
    if (absent) awayDays++;
    const workday = !weekend && !isHoliday(date) && !absent && isWorkingDay(date) ? p.workdayMinutes : 0;
    const cap = dayCapacity(workday, fixed.filter((f) => f.day === key));
    days.push({ workday, fixed: cap.fixed, available: cap.available, scheduled: blocks.filter((b) => b.day === key && !b.unplanned).reduce((s, b) => s + b.minutes, 0) });
  }
  const L = weekLoad(days, p.bufferPct);
  const byFamily = emptyFam();
  for (const b of blocks) if (!b.unplanned) byFamily[b.family ?? "NONE"] += b.minutes;
  const dealMinutes = new Map<string, number>();
  for (const b of blocks) if (b.dealId) dealMinutes.set(b.dealId, (dealMinutes.get(b.dealId) ?? 0) + b.minutes);
  return {
    load: { id: p.id, name: p.name, available: L.available, scheduled: L.scheduled, reserve: L.reserve, free: L.free, over: L.over, reserveUsed: L.reserveUsed, byFamily, awayDays, outlook: cal.state },
    dealMinutes,
  };
}

/** Each person's Top 5 by Eságara (as in «Mis Top 5») and the minutes that person gave each one in the week. A deal
 *  with no Eságara yet is not one of the big ones. */
async function topsOf(people: string[], minutesBy: Map<string, Map<string, number>>) {
  const items = await focusItems(null, (await getFocusPolicy()).value);
  const tops = new Map<string, TopDeal[]>();
  for (const id of people) {
    const mine = items.filter((x) => x.ownerId === id && x.esagara != null && x.esagara > 0).sort((a, b) => b.esagara! - a.esagara!).slice(0, TEAM_RULES.topPerPerson);
    tops.set(id, mine.map((x) => ({ dealId: x.dealId, code: x.code, account: x.account, esagara: x.esagara!, minutes: minutesBy.get(id)?.get(x.dealId) ?? 0 })));
  }
  return tops;
}

/** «Semana de mi equipo» (§28). */
export async function teamWeek(viewer: { id: string; role: Role }, weekStart: Date, now: Date = today()) {
  const scope = await teamScope(viewer);
  const people: Person[] = scope.ids.length ? await db.user.findMany({ where: { id: { in: scope.ids }, active: true }, select: PERSON, orderBy: { name: "asc" } }) : [];
  const loads = await mapLimit(people, 4, (p) => personLoad(p, weekStart, now));
  const list = loads.map((l) => l.load);
  const tops = people.length ? await topsOf(people.map((p) => p.id), new Map(people.map((p, k) => [p.id, loads[k].dealMinutes]))) : new Map<string, TopDeal[]>();
  const current = weekStart <= now && now < addDays(weekStart, 7);
  return { scope: scope.kind, people: list, totals: teamTotals(list), flags: teamFlags(list, tops, current), current };
}

// ---------- Real time of many people over a period (the function's week, the organisation's month) ----------

const ZERO = Object.fromEntries(OUTCOMES.map((k) => [k, 0])) as Record<OutcomeKey, number>;

async function timeOf(people: { id: string; role: Role }[], from: Date, to: Date) {
  const ids = people.map((p) => p.id);
  const roleOf = new Map(people.map((p) => [p.id, p.role as string]));
  const span = { gte: bogotaTime(from, 0), lt: bogotaTime(to, 0) };
  const fam = { family: true, activity: true, projectId: true, explorationId: true, accountId: true, deal: { select: { stage: true, poAcceptedAt: true } } } as const;
  const [entries, planned, closed, moves] = ids.length ? await Promise.all([
    db.workEntry.findMany({ where: { userId: { in: ids }, kind: "TIME", day: { gte: from, lt: to } }, select: { minutes: true, userId: true, taskId: true, task: { select: { ...fam, unplanned: true } } } }),
    db.task.findMany({ where: { assigneeId: { in: ids }, unplanned: false, OR: [{ plannedFor: { gte: from, lt: to } }, { scheduledAt: span }] }, select: { ...fam, plannedFor: true, scheduledAt: true, estimateMinutes: true } }),
    db.task.findMany({ where: { assigneeId: { in: ids }, result: { in: ["UNNEEDED", "BLOCKED", "WAITING", "DECISION"] }, resultAt: span }, select: { result: true, estimateMinutes: true } }),
    db.workEntry.count({ where: { userId: { in: ids }, kind: "MOVE", day: { gte: from, lt: to } } }),
  ]) : [[], [], [], 0] as const;
  const famOf = (k: (typeof planned)[number] | (typeof entries)[number]["task"]) => familyOf({ family: k.family, activity: k.activity, deal: k.deal, hasProject: !!k.projectId, hasExploration: !!k.explorationId, hasAccount: !!k.accountId });

  const real = emptyFam(), plan = emptyFam(), byRole: Record<string, FamMinutes> = {};
  const list: TimeEntry[] = [];
  let total = 0, unplanned = 0, noActivity = 0;
  for (const e of entries) {
    const m = e.minutes ?? 0;
    if (!m) continue;
    const f = famOf(e.task), role = roleOf.get(e.userId) ?? "";
    real[f ?? "NONE"] += m; total += m;
    (byRole[role] ??= emptyFam())[f ?? "NONE"] += m;
    if (e.task.unplanned) unplanned += m;
    if (!e.task.activity) noActivity += m;
    list.push({ minutes: m, activity: e.task.activity, family: f, userId: e.userId, role, taskId: e.taskId });
  }
  for (const k of planned) {
    const day = k.scheduledAt ? dayOfInstant(k.scheduledAt) : k.plannedFor;
    if (!day || day < from || day >= to) continue;
    plan[famOf(k) ?? "NONE"] += k.estimateMinutes ?? DEFAULT_MINUTES;
  }
  const unneeded = closed.filter((k) => k.result === "UNNEEDED");
  const waste: Waste = {
    real: total, unplanned, noActivity, moves,
    unneededBlocks: unneeded.length, unneededMinutes: unneeded.reduce((s, k) => s + (k.estimateMinutes ?? DEFAULT_MINUTES), 0),
    blocked: closed.filter((k) => k.result === "BLOCKED").length, waiting: closed.filter((k) => k.result === "WAITING").length, decision: closed.filter((k) => k.result === "DECISION").length,
  };
  return { real, planned: plan, byRole, rows: activityRows(list), waste, withTime: new Set(entries.filter((e) => e.minutes).map((e) => e.userId)).size };
}

const monthName = (d: Date, es: boolean) => new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { month: "long", timeZone: "UTC" }).format(d);
/** «este mes» or «en noviembre», for the sentences of the automation insights. */
export const monthWhen = (monthStart: Date, now: Date) => {
  const current = monthStart.getUTCFullYear() === now.getUTCFullYear() && monthStart.getUTCMonth() === now.getUTCMonth();
  return { es: current ? "este mes" : `en ${monthName(monthStart, true)}`, en: current ? "this month" : `in ${monthName(monthStart, false)}` };
};
export const monthStartOf = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
export const nextMonth = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));

/** «Función comercial» (§29): the commercial function's week, in totals. No person is named here; whoever leads
 *  them sees each person in «Semana de mi equipo». */
export async function functionWeek(weekStart: Date, now: Date = today()) {
  const weekEnd = addDays(weekStart, 7);
  const people: Person[] = await db.user.findMany({ where: { active: true, role: { in: COMMERCIAL_ROLES } }, select: PERSON, orderBy: { name: "asc" } });
  const ids = people.map((p) => p.id);
  const loads = await mapLimit(people, 4, (p) => personLoad(p, weekStart, now));
  const list = loads.map((l) => l.load);
  // The automation figures are the month's: the month of the week's Monday, or this month for the week in course.
  const month = monthStartOf(weekStart <= now && now < weekEnd ? now : weekStart);
  const inWeek = { OR: [{ plannedFor: { gte: weekStart, lt: weekEnd } }, { scheduledAt: { gte: bogotaTime(weekStart, 0), lt: bogotaTime(weekEnd, 0) } }] };
  const [time, outcomes, before, focus, dealTasks, invoices, blockers, stopped, monthTime] = await Promise.all([
    timeOf(people, weekStart, weekEnd),
    ids.length ? happenings(ids, weekStart, weekEnd).then((h) => h.counts) : Promise.resolve(ZERO),
    ids.length ? happenings(ids, addDays(weekStart, -56), weekStart).then((h) => h.counts) : Promise.resolve(ZERO),
    getFocusPolicy().then((p) => focusViews(null, p.value)),
    db.task.findMany({ where: { dealId: { not: null }, ...inWeek }, select: { dealId: true, plannedFor: true, scheduledAt: true, estimateMinutes: true, unplanned: true } }),
    db.invoice.findMany({ where: { deal: { internal: false } }, select: { dueAt: true, amount: true, ...invoiceCashInclude } }),
    db.cashBlocker.findMany({ where: { resolvedAt: null }, orderBy: { blockedValue: "desc" }, select: { id: true, blockedValue: true, narrative: true, deal: { select: { id: true, code: true, account: { select: { name: true } } } } } }),
    ids.length ? db.task.findMany({ where: { assigneeId: { in: ids }, result: { in: ["BLOCKED", "DECISION"] }, resultAt: { gte: bogotaTime(weekStart, 0), lt: bogotaTime(weekEnd, 0) } }, select: { result: true, deal: { select: { id: true, code: true, account: { select: { name: true } } } } } }) : Promise.resolve([]),
    timeOf(people, month, nextMonth(month)),
  ]);
  const minutesOn = new Map<string, number>();
  for (const k of dealTasks) {
    const day = iso(k.scheduledAt ? dayOfInstant(k.scheduledAt) : k.plannedFor!);
    if (k.unplanned || day < iso(weekStart) || day >= iso(weekEnd)) continue;
    minutesOn.set(k.dealId!, (minutesOn.get(k.dealId!) ?? 0) + (k.estimateMinutes ?? DEFAULT_MINUTES));
  }
  const deal = (x: (typeof focus.top5)[number]) => ({ dealId: x.dealId, code: x.code, account: x.account, solution: x.solution, esagara: x.esagara ?? 0, nextDecision: x.nextDecision ? iso(x.nextDecision) : null, minutes: minutesOn.get(x.dealId) ?? 0 });
  const T0 = today();
  const open = invoices.map((v) => ({ due: v.dueAt, balance: invoiceCash(v).balance })).filter((v) => v.balance > 0.005);
  const overdue = open.filter((v) => v.due < T0);
  const hadAny = OUTCOMES.some((k) => before[k] > 0);
  return {
    people: list.length, totals: teamTotals(list), real: time.real, realTotal: time.waste.real,
    outcomes, avg: hadAny ? (Object.fromEntries(OUTCOMES.map((k) => [k, before[k] / 8])) as Record<OutcomeKey, number>) : null,
    top5: focus.top5.map(deal), movers: focus.monthMovers.map(deal),
    cartera: { open: sumMoney(open.map((v) => v.balance)), openN: open.length, overdue: sumMoney(overdue.map((v) => v.balance)), overdueN: overdue.length },
    blockers: { n: blockers.length, value: sumMoney(blockers.map((b) => Number(b.blockedValue))), top: blockers.slice(0, 3).map((b) => ({ id: b.id, value: Number(b.blockedValue), narrative: b.narrative, dealId: b.deal.id, code: b.deal.code, account: b.deal.account.name })) },
    stopped: { n: stopped.length, needs: [...new Map(stopped.filter((k) => k.deal).map((k) => [k.deal!.id, { dealId: k.deal!.id, code: k.deal!.code, account: k.deal!.account.name, result: k.result! }])).values()], loose: stopped.filter((k) => !k.deal).length },
    month, automation: automationInsights(monthTime.rows, monthWhen(month, now)),
  };
}

/** «Organización» (§30–§31): where the time of everyone who works in SOLU went in a month, by family and by
 *  function, what was lost on the way, and the activities SOLU could take over. */
export async function orgMonth(month: Date, now: Date = today()) {
  const people = await db.user.findMany({ where: { active: true, role: { in: WORK_ROLES } }, select: { id: true, role: true } });
  const time = await timeOf(people, month, nextMonth(month));
  const roles = [...new Set(people.map((p) => p.role as string))];
  return {
    month, people: people.length, withTime: time.withTime, real: time.real, planned: time.planned, byRole: time.byRole,
    peopleByRole: Object.fromEntries(roles.map((r) => [r, people.filter((p) => p.role === r).length])) as Record<string, number>,
    rows: time.rows, waste: time.waste, automation: automationInsights(time.rows, monthWhen(month, now), 10),
  };
}
