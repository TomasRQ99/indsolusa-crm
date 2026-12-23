import type { Lang } from "@prisma/client";
import { db } from "./db";
import { addDays, daysBetween, today } from "./domain";
import { isHoliday, isWorkingDay } from "./holidays";
import { absentOn } from "./admin-rules";
import { bogotaTime, listEvents, OutlookError, type OutlookEvent } from "./outlook";
import { focusViews, getFocusPolicy } from "./focus";
import { buildPanorama } from "./panorama";
import type { Panorama } from "./panorama-rules";
import {
  bySuggest, dayCapacity, DAY_START_MIN, DEFAULT_MINUTES, familyOf, firstGap, familyOfPanorama, FAMILIES, hiddenByMark, iso, nameOfPanorama, QUIET_CUSTOMER_DAYS, QUIET_SHOWN,
  seriesDays, weekLoad, weekStartOf, type Busy, type Family, type Mark, type Suggestion, type WeekLoad,
} from "./week-rules";
import { SERIES_KIND, sessionDay } from "./monday-rules";

// MI SEMANA: one person's week as SOLU knows it. A work block is a to-do with time (Task with `plannedFor`, and
// `scheduledAt` when it has an hour), so «Hoy», Pendientes and Outlook keep working on the same record.
// Nothing here is typed again: meetings come from Outlook, days off from Administración, and every suggestion
// from a fact already on record.

const DAY = 864e5;
const MIN = 60000;
type Who = { id: string; name: string; email: string; lang: Lang; workdayMinutes: number; bufferPct: number; outlookConnectedAt: Date | null };

/** What happened on a block, newest first: real time, a note, the result it was closed with, a reschedule. */
export type BlockLog = { id: string; kind: "TIME" | "NOTE" | "RESULT" | "MOVE"; day: string; minutes: number | null; source: string | null; result: string | null; text: string | null; next: string | null; nextOn: string | null; at: string };
export type WeekBlock = {
  id: string; title: string; day: string; /** minutes from midnight, company time; null = on the day, no hour yet */ start: number | null; minutes: number;
  family: Family | null; /** the family was read by SOLU, not chosen */ guessed: boolean;
  activity: string | null; purpose: string | null; done: boolean; account: string | null; dealId: string | null; dealCode: string | null;
  refLabel: string | null; href: string | null; seriesId: string | null; inOutlook: boolean; due: string | null; from: string | null;
  /** Mi día · minutes really worked, as the person told them (timer or by hand); 0 = none on record */ real: number;
  /** the instant its timer started, while it runs */ timerAt: string | null;
  /** what changed when it was closed (day-rules RESULT) */ result: string | null;
  /** work done without having been planned, told afterwards: it does not count as planned */ unplanned: boolean;
  /** the customer's page, when the block is tied to one */ accountHref: string | null;
  log: BlockLog[];
  /** this week's block of the person's «Lunes de prospección»: it opens the session */ session?: boolean;
};
export type WeekFixed = { key: string; day: string; start: number | null; minutes: number; title: string; kind: "outlook" | "project" | "visit"; href: string | null };
export type WeekDay = {
  day: string; today: boolean; past: boolean; off: null | "weekend" | "holiday" | "absence"; trip: string | null;
  workday: number; fixed: number; available: number; scheduled: number;
  /** minutes really worked that day, on any block */ real: number;
};
export type TopCard = {
  dealId: string; code: string | null; account: string; solution: string; sale: number | null; esagara: number | null; pct: number | null;
  position: string; nextMove: string | null; nextMoveDate: string | null; risk: string | null; family: Family; /** minutes of this week already given to it */ reserved: number;
};
export type WeekSeriesRow = { id: string; title: string; family: Family | null; activity: string | null; weekdays: number[]; startMin: number; minutes: number; paused: boolean; /** the person's «Lunes de prospección»: it is changed from its own page */ session?: boolean };
export type Kept = { key: string; title: string; who: string; state: "SNOOZED" | "DISMISSED" | "DELEGATED"; until: string | null; toName: string | null };
export type Week = {
  start: string; end: string; isCurrent: boolean; days: WeekDay[]; showWeekend: boolean; fromMin: number; toMin: number; nowMin: number | null;
  blocks: WeekBlock[]; fixed: WeekFixed[]; load: WeekLoad; bufferPct: number; byFamily: Record<Family | "NONE", number>;
  /** `day`: the day it belongs on · `none`: a to-do SOLU could not place in a family */
  suggestions: (Suggestion & { day?: string; none?: boolean })[]; kept: Kept[]; top5: TopCard[]; series: WeekSeriesRow[];
  /** every customer of the person with no contact for 45 days; `suggestions` carries the first few of them only */
  quietTotal: number;
  people: { id: string; name: string }[]; outlook: { connected: boolean; error: string | null };
  /** the block whose timer is running, wherever it is planned (one per person) */
  running: { id: string; title: string; timerAt: string } | null;
};

const famOrNull = (v: string | null): Family | null => (FAMILIES as readonly string[]).includes(v ?? "") ? (v as Family) : null;
/** Company-time minute of the day of an instant, counted from that calendar day. */
const minuteOf = (at: Date, day: Date) => Math.round((at.getTime() - bogotaTime(day, 0).getTime()) / MIN);
/** The company calendar day an instant falls on. */
export const dayOfInstant = (at: Date) => new Date(Math.floor((at.getTime() - 5 * 3600000) / DAY) * DAY);

/** Each week's blocks of the series that repeat: made once, the first time the week is looked at. A block the
 *  person moved, finished or took out is never made again. */
export async function ensureSeries(user: { id: string }, weekStart: Date, now: Date = today()) {
  if (addDays(weekStart, 6) < now) return;
  const series = await db.workSeries.findMany({ where: { userId: user.id, endedAt: null, pausedAt: null } });
  if (!series.length) return;
  const away = await db.absenceRecord.findMany({ where: { userId: user.id, status: "APPROVED", startsOn: { lte: addDays(weekStart, 6) }, endsOn: { gte: weekStart } }, select: { status: true, startsOn: true, endsOn: true } });
  const data = series.filter((s) => s.kind !== SERIES_KIND).flatMap((s) =>
    seriesDays(s, weekStart, now).filter((d) => !absentOn(away, d)).map((d) => ({
      title: s.title, family: s.family, activity: s.activity, assigneeId: user.id, dueDate: d, plannedFor: d, scheduledAt: bogotaTime(d, s.startMin), estimateMinutes: s.minutes, seriesId: s.id, seriesDay: d,
    })),
  );
  // «Lunes de prospección»: one block a week, kept under the week's Monday. When Monday is a holiday or a day off it
  // goes to the next working day of that week instead of being skipped. Once its day has passed it is not made here:
  // the person can still start the session from its page, and the block is made that day.
  const mine = series.filter((s) => s.kind === SERIES_KIND && weekStartOf(s.startsOn) <= weekStart && !s.skipped.some((d) => iso(d) === iso(weekStart)))
    .sort((a, b) => b.startsOn.getTime() - a.startsOn.getTime() || b.createdAt.getTime() - a.createdAt.getTime())[0];
  const day = mine ? sessionDay(weekStart, (d) => absentOn(away, d)) : null;
  if (mine && day && day >= now && !(await db.task.count({ where: { assigneeId: user.id, seriesDay: weekStart, series: { is: { userId: user.id, kind: SERIES_KIND } } } }))) {
    data.push({ title: mine.title, family: mine.family, activity: mine.activity, assigneeId: user.id, dueDate: day, plannedFor: day, scheduledAt: bogotaTime(day, mine.startMin), estimateMinutes: mine.minutes, seriesId: mine.id, seriesDay: weekStart });
  }
  if (data.length) await db.task.createMany({ data, skipDuplicates: true });
}

const blockSelect = {
  id: true, title: true, status: true, dueDate: true, plannedFor: true, scheduledAt: true, estimateMinutes: true, outlookEventId: true, family: true, activity: true, purpose: true,
  refLabel: true, refHref: true, sourceKey: true, seriesId: true, delegatedByName: true, projectId: true, explorationId: true, accountId: true, timerAt: true, result: true, unplanned: true,
  account: { select: { id: true, name: true } }, deal: { select: { id: true, code: true, stage: true, poAcceptedAt: true } }, series: { select: { kind: true } },
} as const;

/** `opts.agenda`: Outlook events someone already read for these days («Hoy» reads today's once and shares them),
 *  so the calendar is not asked twice for the same page.
 *  `opts.look`: only read. The week's repeating blocks are not made: a background email must never put a block in
 *  a person's week that the person has not seen.
 *  `opts.panorama`: the person's panorama when the caller already read it, so it is not read twice. */
export async function buildWeek(user: Who, weekStart: Date, now: Date = today(), opts: { agenda?: Promise<{ events: OutlookEvent[]; error: string | null }>; look?: boolean; panorama?: Promise<Panorama | null> } = {}): Promise<Week> {
  const es = user.lang === "ES";
  const t = (a: string, b: string) => (es ? a : b);
  const weekEnd = addDays(weekStart, 7);
  const lastDay = addDays(weekStart, 6);
  const ds = (d: Date) => new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(d);
  const usd = (n: number) => `US$ ${new Intl.NumberFormat(es ? "es-CO" : "en-US", { maximumFractionDigits: 0 }).format(n)}`;

  if (!opts.look) await ensureSeries(user, weekStart, now);

  const outlookRead: Promise<{ events: OutlookEvent[]; error: string | null }> = opts.agenda ? opts.agenda : user.outlookConnectedAt
    ? listEvents(user.email, bogotaTime(weekStart, 0), bogotaTime(weekEnd, 0)).then((events) => ({ events, error: null as string | null }), (e) => ({ events: [] as OutlookEvent[], error: e instanceof OutlookError ? e.code : "OTHER" }))
    : Promise.resolve({ events: [], error: null });

  const inWeek = { OR: [{ plannedFor: { gte: weekStart, lt: weekEnd } }, { scheduledAt: { gte: bogotaTime(weekStart, 0), lt: bogotaTime(weekEnd, 0) } }] };
  const [tasks, away, trips, visits, seats, cal, series, marks, loose, keyed, people, pan, policy, entries, timer] = await Promise.all([
    db.task.findMany({ where: { assigneeId: user.id, ...inWeek }, select: blockSelect }),
    db.absenceRecord.findMany({ where: { userId: user.id, status: "APPROVED", startsOn: { lte: lastDay }, endsOn: { gte: weekStart } }, select: { status: true, startsOn: true, endsOn: true } }),
    db.commercialMission.findMany({ where: { ownerId: user.id, startDate: { lte: lastDay }, endDate: { gte: weekStart } }, select: { destination: true, startDate: true, endDate: true } }),
    db.visitPlan.findMany({ where: { ownerId: user.id, status: "PLANNED", plannedAt: { gte: weekStart, lt: weekEnd } }, select: { id: true, plannedAt: true, account: { select: { id: true, name: true } } } }),
    db.projectMember.findMany({ where: { userId: user.id, how: { not: "INVITED" }, project: { kind: "PROJECT", closedAt: null } }, select: { projectId: true } }),
    outlookRead,
    db.workSeries.findMany({ where: { userId: user.id, endedAt: null }, orderBy: [{ startMin: "asc" }, { createdAt: "asc" }] }),
    db.workSuggestionMark.findMany({ where: { userId: user.id } }),
    // To-dos with no time given yet, or left over from an earlier week.
    db.task.findMany({ where: { assigneeId: user.id, status: "OPEN", OR: [{ plannedFor: null }, { plannedFor: { lt: weekStart < now ? weekStart : now } }] }, select: blockSelect, orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }], take: 80 }),
    db.task.findMany({ where: { status: "OPEN", sourceKey: { not: null } }, select: { sourceKey: true, assigneeId: true } }),
    db.user.findMany({ where: { active: true, id: { not: user.id }, role: { not: "JUNTA" } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    opts.panorama ?? buildPanorama(user.id, user.lang, now),
    getFocusPolicy(),
    // Mi día: what happened on this week's blocks, and the real time of each day of the week on any block.
    db.workEntry.findMany({ where: { userId: user.id, OR: [{ day: { gte: weekStart, lt: weekEnd }, kind: "TIME" }, { task: { assigneeId: user.id, ...inWeek } }] }, orderBy: { createdAt: "desc" }, take: 600 }),
    db.task.findFirst({ where: { assigneeId: user.id, timerAt: { not: null } }, select: { id: true, title: true, timerAt: true } }),
  ]);
  const led = await db.project.findMany({ where: { kind: "PROJECT", closedAt: null, OR: [{ leadId: user.id }, { createdById: user.id }] }, select: { id: true } });
  const projectIds = [...new Set([...seats.map((s) => s.projectId), ...led.map((p) => p.id)])];
  const [dates, focus] = await Promise.all([
    projectIds.length ? db.projectDate.findMany({ where: { projectId: { in: projectIds }, doneAt: null, day: { gte: weekStart, lt: weekEnd } }, select: { id: true, title: true, day: true, time: true, minutes: true, project: { select: { id: true, code: true } } } }) : Promise.resolve([]),
    focusViews(user.id, policy.value),
  ]);

  // ---------- Blocks ----------
  const logBy = new Map<string, BlockLog[]>();
  const realBy = new Map<string, number>();
  const realByDay = new Map<string, number>();
  for (const e of entries) {
    if (e.kind === "TIME" && e.minutes) {
      realBy.set(e.taskId, (realBy.get(e.taskId) ?? 0) + e.minutes);
      realByDay.set(iso(e.day), (realByDay.get(iso(e.day)) ?? 0) + e.minutes);
    }
    const list = logBy.get(e.taskId) ?? [];
    if (list.length < 12) list.push({ id: e.id, kind: e.kind as BlockLog["kind"], day: iso(e.day), minutes: e.minutes, source: e.source, result: e.result, text: e.text, next: e.next, nextOn: e.nextOn ? iso(e.nextOn) : null, at: e.createdAt.toISOString() });
    logBy.set(e.taskId, list);
  }
  const toBlock = (k: (typeof tasks)[number]): WeekBlock => {
    const day = k.scheduledAt ? dayOfInstant(k.scheduledAt) : k.plannedFor!;
    const family = familyOf({ family: k.family, activity: k.activity, deal: k.deal, hasProject: !!k.projectId, hasExploration: !!k.explorationId, hasAccount: !!k.accountId });
    return {
      id: k.id, title: k.title, day: iso(day), start: k.scheduledAt ? minuteOf(k.scheduledAt, day) : null, minutes: k.estimateMinutes ?? DEFAULT_MINUTES,
      family, guessed: !!family && !famOrNull(k.family), activity: k.activity, purpose: k.purpose, done: k.status === "DONE", account: k.account?.name ?? null,
      dealId: k.deal?.id ?? null, dealCode: k.deal?.code ?? null, refLabel: k.refLabel,
      href: k.refHref ?? (k.deal ? `/deals/${k.deal.id}` : k.account ? `/accounts/${k.account.id}` : k.projectId ? `/proyectos/${k.projectId}` : null),
      seriesId: k.seriesId, inOutlook: !!k.outlookEventId, due: k.dueDate ? iso(k.dueDate) : null, from: k.delegatedByName,
      real: realBy.get(k.id) ?? 0, timerAt: k.timerAt ? k.timerAt.toISOString() : null, result: k.result, unplanned: k.unplanned, accountHref: k.account ? `/accounts/${k.account.id}` : null, log: logBy.get(k.id) ?? [],
      session: k.series?.kind === SERIES_KIND,
    };
  };
  const blocks = tasks.map(toBlock).filter((b) => b.day >= iso(weekStart) && b.day < iso(weekEnd));

  // ---------- Meetings and fixed commitments ----------
  const mine = new Set(tasks.map((k) => k.outlookEventId).filter(Boolean));
  const fixed: WeekFixed[] = [];
  for (const e of cal.events) {
    if (e.fromSolu || mine.has(e.id) || e.showAs === "free") continue;
    const day = dayOfInstant(e.start);
    if (day < weekStart || day >= weekEnd) continue;
    if (e.isAllDay) { fixed.push({ key: `o-${e.id}`, day: iso(day), start: null, minutes: 0, title: e.subject, kind: "outlook", href: e.webLink || null }); continue; }
    const start = minuteOf(e.start, day);
    fixed.push({ key: `o-${e.id}`, day: iso(day), start, minutes: Math.max(15, Math.min(24 * 60 - start, Math.round((e.end.getTime() - e.start.getTime()) / MIN))), title: e.subject, kind: "outlook", href: e.webLink || null });
  }
  for (const d of dates) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(d.time ?? "");
    fixed.push({ key: `p-${d.id}`, day: iso(d.day), start: m ? Number(m[1]) * 60 + Number(m[2]) : null, minutes: m ? d.minutes : 0, title: `${d.project.code} · ${d.title}`, kind: "project", href: `/proyectos/${d.project.id}` });
  }
  // A planned visit has a day but no hour: it shows on its day and SOLU offers to reserve its time.
  for (const v of visits) if (v.plannedAt) fixed.push({ key: `v-${v.id}`, day: iso(v.plannedAt), start: null, minutes: 0, title: t(`Visita · ${v.account.name}`, `Visit · ${v.account.name}`), kind: "visit", href: `/visitas/${v.id}` });

  // ---------- Days and capacity ----------
  const days: WeekDay[] = [];
  for (let k = 0; k < 7; k++) {
    const date = addDays(weekStart, k), key = iso(date);
    const off: WeekDay["off"] = date.getUTCDay() === 0 || date.getUTCDay() === 6 ? "weekend" : isHoliday(date) ? "holiday" : absentOn(away, date) ? "absence" : null;
    const workday = !off && isWorkingDay(date) ? user.workdayMinutes : 0;
    const cap = dayCapacity(workday, fixed.filter((f) => f.day === key && f.start != null).map((f) => ({ start: f.start!, minutes: f.minutes })));
    const trip = trips.find((m) => m.startDate <= date && date <= m.endDate);
    days.push({
      day: key, today: date.getTime() === now.getTime(), past: date < now, off, trip: trip ? trip.destination : null, workday, fixed: cap.fixed, available: cap.available,
      scheduled: blocks.filter((b) => b.day === key && !b.unplanned).reduce((s, b) => s + b.minutes, 0), real: realByDay.get(key) ?? 0,
    });
  }
  const load = weekLoad(days, user.bufferPct);
  const byFamily = { FUTURO: 0, CONVERTIR: 0, CUMPLIR: 0, CAJA: 0, RECURSOS: 0, NONE: 0 } as Record<Family | "NONE", number>;
  for (const b of blocks) if (!b.unplanned) byFamily[b.family ?? "NONE"] += b.minutes;

  const timed = [...blocks.filter((b) => b.start != null).map((b) => ({ start: b.start!, minutes: b.minutes })), ...fixed.filter((f) => f.start != null).map((f) => ({ start: f.start!, minutes: f.minutes }))];
  const fromMin = Math.max(0, Math.min(7 * 60, ...timed.map((x) => Math.floor(x.start / 60) * 60)));
  const toMin = Math.min(24 * 60, Math.max(18 * 60, ...timed.map((x) => Math.ceil((x.start + x.minutes) / 60) * 60)));
  const isCurrent = weekStart <= now && now < weekEnd;

  // ---------- What SOLU suggests ----------
  const all: (Suggestion & { day?: string })[] = [];
  const onCalendar = new Set(dates.filter((d) => /^\d{1,2}:\d{2}$/.test(d.time ?? "")).map((d) => d.id));
  const dealIdOf = (href: string) => /^\/deals\/([A-Za-z0-9_-]+)/.exec(href)?.[1] ?? null;
  if (pan) {
    for (const a of pan.areas) {
      for (const it of [...a.care, ...a.coming]) {
        const family = familyOfPanorama(a.key, it.key);
        if (!family || onCalendar.has(it.key)) continue; // a project meeting with an hour is already on the week
        const n = nameOfPanorama(a.key, it.key, it.who, es);
        all.push({ key: `pan:${a.key}:${it.key}`, family, tone: it.tone, title: n.title, detail: it.text, who: it.who, code: it.code, href: it.href, in: it.in, minutes: DEFAULT_MINUTES, activity: n.activity, dealId: dealIdOf(it.href) });
      }
    }
  }
  const seenDeals = new Set(all.map((s) => s.dealId).filter(Boolean));
  for (const f of focus.attention) {
    if (seenDeals.has(f.dealId)) continue;
    all.push({
      key: `focus:${f.dealId}`, family: f.quoteStatus === "ACCEPTED" ? "CUMPLIR" : "CONVERTIR", tone: "attn", title: t(`Mover el negocio · ${f.account}`, `Move the deal · ${f.account}`),
      detail: t(`Eságara de ${usd(f.esagara ?? 0)} sin movimiento hace ${f.daysQuiet} días. ${f.position.es}.`, `Eságara of ${usd(f.esagara ?? 0)} with no movement for ${f.daysQuiet} days. ${f.position.en}.`),
      who: f.account, code: f.code ?? "", href: `/deals/${f.dealId}`, in: null, minutes: DEFAULT_MINUTES, activity: "seguimiento", dealId: f.dealId,
    });
  }
  for (const v of visits) {
    if (!v.plannedAt || v.plannedAt < now) continue;
    all.push({
      key: `visit:${v.id}`, family: "FUTURO", tone: "info", title: t(`Visita · ${v.account.name}`, `Visit · ${v.account.name}`),
      detail: t(`Visita planeada para el ${ds(v.plannedAt)}. Reserva el tiempo de la visita y el de prepararla.`, `Visit planned for ${ds(v.plannedAt)}. Reserve the time for the visit and for preparing it.`),
      who: v.account.name, code: "", href: `/visitas/${v.id}`, in: daysBetween(now, v.plannedAt), minutes: 60, activity: "visitas", accountId: v.account.id, day: iso(v.plannedAt),
    });
  }
  const [futures, explorations, accounts] = await Promise.all([
    db.futureOpportunity.findMany({ where: { status: "OPEN", ownerId: user.id, OR: [{ nextMoveAt: { lte: lastDay > now ? lastDay : now } }, { nextMoveAt: null, expectedAt: { lte: addDays(now, 30) } }] }, select: { id: true, description: true, expectedAt: true, nextMove: true, nextMoveAt: true, account: { select: { id: true, name: true } } }, take: 12 }),
    db.exploration.findMany({ where: { ownerId: user.id, lifecycle: "ACTIVE", nextMoveAt: { lte: lastDay > now ? lastDay : now } }, select: { id: true, name: true, nextMove: true, nextMoveAt: true }, take: 12 }),
    db.account.findMany({ where: { ownerId: user.id, internal: false }, select: { id: true, name: true, createdAt: true, strategic: { select: { active: true } }, _count: { select: { deals: true } } }, take: 500 }),
  ]);
  const cutText = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
  for (const f of futures) {
    const who = f.account?.name ?? "";
    const when = f.nextMoveAt ?? f.expectedAt;
    all.push({
      key: `future:${f.id}`, family: "FUTURO", tone: f.nextMoveAt && f.nextMoveAt < now ? "attn" : "info", title: t(`Proyecto futuro${who ? ` · ${who}` : ""}`, `Future project${who ? ` · ${who}` : ""}`),
      detail: f.nextMove
        ? t(`«${cutText(f.description, 70)}»: próximo movimiento${f.nextMoveAt ? ` el ${ds(f.nextMoveAt)}` : ""}, «${cutText(f.nextMove, 80)}».`, `"${cutText(f.description, 70)}": next move${f.nextMoveAt ? ` on ${ds(f.nextMoveAt)}` : ""}, "${cutText(f.nextMove, 80)}".`)
        : t(`«${cutText(f.description, 90)}»${f.expectedAt ? `, esperado para el ${ds(f.expectedAt)}` : ""}. Aún no tiene próximo movimiento.`, `"${cutText(f.description, 90)}"${f.expectedAt ? `, expected for ${ds(f.expectedAt)}` : ""}. It has no next move yet.`),
      who, code: "", href: f.account ? `/accounts/${f.account.id}` : "/comercial/foco", in: when ? daysBetween(now, when) : null, minutes: DEFAULT_MINUTES, activity: "proyectos-futuros", accountId: f.account?.id ?? null,
    });
  }
  for (const x of explorations) {
    all.push({
      key: `explore:${x.id}`, family: "FUTURO", tone: x.nextMoveAt && x.nextMoveAt < now ? "attn" : "info", title: t(`Exploración · ${cutText(x.name, 50)}`, `Exploration · ${cutText(x.name, 50)}`),
      detail: t(`Próximo movimiento${x.nextMoveAt ? ` el ${ds(x.nextMoveAt)}` : ""}${x.nextMove ? `: «${cutText(x.nextMove, 90)}»` : ""}.`, `Next move${x.nextMoveAt ? ` on ${ds(x.nextMoveAt)}` : ""}${x.nextMove ? `: "${cutText(x.nextMove, 90)}"` : ""}.`),
      who: "", code: "", href: `/mercado/exploraciones/${x.id}`, in: x.nextMoveAt ? daysBetween(now, x.nextMoveAt) : null, minutes: DEFAULT_MINUTES, activity: "exploracion",
    });
  }
  // Customers with no contact on record for 45 days: the strategic ones first, then those that already had business,
  // then the ones still to activate. A handful, not the whole book.
  let quietTotal = 0;
  if (accounts.length) {
    const last = await db.activity.groupBy({ by: ["accountId"], where: { accountId: { in: accounts.map((a) => a.id) }, type: { in: ["CALL", "MEETING", "EMAIL"] } }, _max: { occurredAt: true } });
    const lastBy = new Map(last.map((l) => [l.accountId!, l._max.occurredAt]));
    const quietAll = accounts
      .map((a) => { const at = lastBy.get(a.id) ?? null; return { ...a, at, days: daysBetween(at ?? a.createdAt, new Date()), strategic: !!a.strategic?.active }; })
      .filter((a) => a.days >= QUIET_CUSTOMER_DAYS);
    quietTotal = quietAll.length;
    const quiet = quietAll
      .sort((a, b) => Number(b.strategic) - Number(a.strategic) || Number(!!b.at) - Number(!!a.at) || b._count.deals - a._count.deals || b.days - a.days)
      .slice(0, QUIET_SHOWN);
    for (const a of quiet) {
      all.push({
        key: `quiet:${a.id}`, family: "FUTURO", tone: a.strategic ? "attn" : "info", title: t(`Contactar · ${a.name}`, `Contact · ${a.name}`),
        detail: a.at
          ? t(`${a.strategic ? "Cliente estratégico sin" : "Sin"} contacto registrado hace ${a.days} días.`, `${a.strategic ? "Strategic customer with no" : "No"} contact on record for ${a.days} days.`)
          : t(`${a.strategic ? "Cliente estratégico: aún" : "Aún"} no tiene un primer contacto registrado.`, `${a.strategic ? "Strategic customer: no" : "No"} first contact on record yet.`),
        who: a.name, code: "", href: `/accounts/${a.id}`, in: null, minutes: DEFAULT_MINUTES, activity: a.at ? "reactivacion" : "activacion", accountId: a.id,
      });
    }
  }
  // To-dos that have no time yet. Their family is read from what they are tied to; the rest go under «Otros pendientes».
  const looseSug: (Suggestion & { day?: string; none?: boolean })[] = loose.map((k) => {
    const family = familyOf({ family: k.family, activity: k.activity, deal: k.deal, hasProject: !!k.projectId, hasExploration: !!k.explorationId, hasAccount: !!k.accountId });
    const n = k.dueDate ? daysBetween(now, k.dueDate) : null;
    const parts = [
      k.dueDate ? (n! < 0 ? t(`Tenía fecha del ${ds(k.dueDate)}.`, `It was due on ${ds(k.dueDate)}.`) : t(`Tiene fecha del ${ds(k.dueDate)}.`, `It is due on ${ds(k.dueDate)}.`)) : t("No tiene fecha.", "It has no date."),
      k.plannedFor ? t(`Tenía tiempo reservado el ${ds(k.plannedFor)}.`, `It had time reserved on ${ds(k.plannedFor)}.`) : "",
      k.delegatedByName ? t(`Te la pasó ${k.delegatedByName}.`, `${k.delegatedByName} handed it to you.`) : "",
    ].filter(Boolean);
    return {
      key: `task:${k.id}`, family: family ?? "RECURSOS", none: !family, tone: n != null && n < 0 ? "attn" : "info", title: k.title, detail: parts.join(" "), who: k.account?.name ?? "", code: k.deal?.code ?? k.refLabel ?? "",
      href: k.refHref ?? (k.deal ? `/deals/${k.deal.id}` : k.account ? `/accounts/${k.account.id}` : k.projectId ? `/proyectos/${k.projectId}` : "/tasks"),
      in: n, minutes: k.estimateMinutes ?? DEFAULT_MINUTES, activity: k.activity, taskId: k.id, dealId: k.deal?.id ?? null, accountId: k.accountId, from: k.delegatedByName,
    };
  });

  const markBy = new Map(marks.map((m) => [m.key, m]));
  const mineOpen = new Set(keyed.filter((k) => k.assigneeId === user.id).map((k) => k.sourceKey!));
  const othersOpen = new Set(keyed.filter((k) => k.assigneeId !== user.id).map((k) => k.sourceKey!));
  const kept: Kept[] = [];
  const suggestions: (Suggestion & { day?: string; none?: boolean })[] = [];
  for (const s of [...all, ...looseSug]) {
    if (mineOpen.has(s.key)) continue; // a block of mine already answers it
    const m = markBy.get(s.key) as (Mark & { toName: string | null }) | undefined;
    if (hiddenByMark(m, s.tone, now, othersOpen.has(s.key))) {
      kept.push({ key: s.key, title: s.title, who: s.who, state: m!.state as Kept["state"], until: m!.until ? iso(m!.until) : null, toName: m!.toName });
      continue;
    }
    suggestions.push(s);
  }
  suggestions.sort(bySuggest);

  // ---------- Mis Top 5 ----------
  const top5: TopCard[] = focus.top5.map((f) => ({
    dealId: f.dealId, code: f.code, account: f.account, solution: f.solution, sale: f.sale, esagara: f.esagara, pct: f.pct, position: es ? f.position.es : f.position.en,
    nextMove: f.nextMove, nextMoveDate: f.nextMoveDate ? iso(f.nextMoveDate) : null, risk: f.risks[0] ? (es ? f.risks[0].es : f.risks[0].en) : null,
    family: f.quoteStatus === "ACCEPTED" ? "CUMPLIR" : "CONVERTIR", reserved: blocks.filter((b) => b.dealId === f.dealId).reduce((s, b) => s + b.minutes, 0),
  }));

  const nowAt = new Date();
  return {
    start: iso(weekStart), end: iso(lastDay), isCurrent, days, showWeekend: [...blocks, ...fixed].some((x) => { const w = new Date(`${x.day}T00:00:00Z`).getUTCDay(); return w === 0 || w === 6; }),
    fromMin, toMin, nowMin: isCurrent ? minuteOf(nowAt, now) : null, blocks, fixed, load, bufferPct: user.bufferPct, byFamily, suggestions, kept, top5, quietTotal,
    series: series.map((s) => ({ id: s.id, title: s.title, family: famOrNull(s.family), activity: s.activity, weekdays: s.weekdays, startMin: s.startMin, minutes: s.minutes, paused: !!s.pausedAt, session: s.kind === SERIES_KIND })),
    people, outlook: { connected: !!user.outlookConnectedAt, error: cal.error },
    running: timer?.timerAt ? { id: timer.id, title: timer.title, timerAt: timer.timerAt.toISOString() } : null,
  };
}

/** Where a new block of `minutes` goes when the person only says «Agendar»: the first free gap of the working day,
 *  from now on, on or before the day it is for when there is one. Null = the week has no room left for it. */
export function placeInWeek(week: Week, minutes: number, prefer: { day?: string; by?: string } = {}, workday: number): { day: string; start: number } | null {
  const open = week.days.filter((d) => !d.past && d.workday > 0);
  const order = prefer.day
    ? [...open.filter((d) => d.day === prefer.day), ...open.filter((d) => d.day !== prefer.day)]
    : prefer.by ? [...open.filter((d) => d.day <= prefer.by!), ...open.filter((d) => d.day > prefer.by!)] : open;
  for (const d of order) {
    const busy: Busy[] = [...week.blocks.filter((b) => b.day === d.day && b.start != null && !b.done), ...week.fixed.filter((f) => f.day === d.day && f.start != null)].map((x) => ({ start: x.start!, minutes: x.minutes }));
    const from = DAY_START_MIN, to = DAY_START_MIN + workday;
    const start = firstGap(busy, from, to, minutes, d.today && week.nowMin != null ? week.nowMin : from);
    if (start != null) return { day: d.day, start };
  }
  return null;
}
