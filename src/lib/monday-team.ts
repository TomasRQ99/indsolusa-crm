import type { Role } from "@prisma/client";
import { db } from "./db";
import { addDays, today } from "./domain";
import { absentOn } from "./admin-rules";
import { canManageAll, WORK_ROLES } from "./permissions";
import { leaderIdsOf, reportIdsOf } from "./team-store";
import { iso, weekStartOf } from "./week-rules";
import { goalFacts, keptOf, toBlock } from "./monday";
import {
  frozenProgress, goalProgress, historyWeeks, isResult, MONDAY, NO_FACTS, SERIES_KIND, teamCounts, weekSession,
  type CommitRow, type GoalFacts, type GoalResult, type Progress, type TeamCell,
} from "./monday-rules";

// LUNES DE PROSPECCIÓN, delivery 3 (owner, 2026-12-22): what a leader reads about the people they accompany, and what
// each person reads about what is seen of them. It is ONE read for both, so the two screens can never disagree.
//
// What leaves this file about a person: the time they committed, the real time of their Monday session, whether it
// was held, their objectives of the week with their progress and how the person confirmed they ended, whether they
// closed the week, and the same for their own earlier weeks.
// What never does: their agenda, any other block, the title or the note of a block, what they wrote under
// «¿Qué pasó?» (WorkGoal.resultNote), the note of a closing (WorkClose.note) or any of the closing's other figures.
// Those columns are not selected here, so they cannot travel to a page by mistake.
//
// Nothing is written: the session's block of a week is only read, never made.

type Viewer = { id: string; role: Role };

export type MondayScope = { /** all: Gerencia and Dirección Comercial · leader: the people the viewer accompanies */ kind: "all" | "leader"; ids: string[] };
/** Whose «Lunes de prospección» the viewer may see. Gerencia and Dirección Comercial: everyone who works in SOLU.
 *  Anyone else: the people they accompany as formal leader or as leader of a team. Never themselves (their own is
 *  on their own page). The answer comes from the signed-in person alone: no page takes a person from the address. */
export async function mondayScope(viewer: Viewer): Promise<MondayScope> {
  if (canManageAll(viewer)) {
    const all = await db.user.findMany({ where: { active: true, role: { in: WORK_ROLES }, id: { not: viewer.id } }, select: { id: true } });
    return { kind: "all", ids: all.map((u) => u.id) };
  }
  return { kind: "leader", ids: await reportIdsOf(viewer.id) };
}

export type TeamGoal = {
  id: string; kind: string; text: string; target: number; refLabel: string | null;
  /** it continues an objective of a week before · that week (null when that objective is gone) · the week it goes on to */ carried: boolean; from: string | null; carriedTo: string | null;
  /** the figures kept when the week was closed, else what is on record now */ progress: Progress; frozen: boolean;
  /** how the person confirmed it ended. Null = not confirmed: what SOLU proposes stays between SOLU and the person. */ result: GoalResult | null;
};
export type TeamWeek = TeamCell & { /** when the person closed that week */ closedAt: string | null };
export type TeamPerson = { id: string; name: string; role: Role; week: TeamWeek; goals: TeamGoal[]; /** their own earlier weeks, newest first */ history: TeamWeek[] };
export type TeamMonday = { week: string; isCurrent: boolean; scope: MondayScope["kind"]; people: TeamPerson[]; counts: ReturnType<typeof teamCounts> };

/** A few people at a time: the live figures of one person's week ask the database several things. */
async function mapLimit<T, R>(xs: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(xs.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, xs.length) }, async () => { while (next < xs.length) { const j = next++; out[j] = await f(xs[j]); } }));
  return out;
}
const at = (userId: string, week: Date) => `${userId}|${iso(week)}`;
function group<T>(xs: T[], key: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of xs) { const k = key(x); const g = m.get(k); if (g) g.push(x); else m.set(k, [x]); }
  return m;
}

/** The rows of these people for one week and their own weeks before. The caller has already decided that the
 *  viewer may see every one of `ids`. `known`: the facts of that week of a person, when the page already asked for them. */
async function readPeople(ids: string[], weekStart: Date, now: Date, known?: Map<string, Promise<GoalFacts>>): Promise<TeamPerson[]> {
  if (!ids.length) return [];
  const thisWeek = weekStartOf(now);
  const weeks = Array.from({ length: MONDAY.teamWeeks + 1 }, (_, k) => addDays(weekStart, -7 * k));
  const oldest = weeks[weeks.length - 1];
  const mine = { userId: { in: ids } };
  const [people, series, tasks, away, goals, closes, firstGoal] = await Promise.all([
    db.user.findMany({ where: { id: { in: ids }, active: true, role: { in: WORK_ROLES } }, select: { id: true, name: true, role: true } }),
    db.workSeries.findMany({ where: { ...mine, kind: SERIES_KIND }, select: { id: true, userId: true, startMin: true, minutes: true, startsOn: true, pausedAt: true, endedAt: true, createdAt: true, skipped: true }, orderBy: { createdAt: "asc" } }),
    // Only the session's own block of each week: no other block of the person is read, and of this one neither the
    // title nor a note.
    db.task.findMany({
      where: { assigneeId: { in: ids }, seriesDay: { in: weeks }, series: { is: { kind: SERIES_KIND } } },
      select: { id: true, assigneeId: true, seriesDay: true, status: true, result: true, plannedFor: true, scheduledAt: true, estimateMinutes: true, timerAt: true, series: { select: { userId: true } } },
    }),
    // Only whether the person was away: the kind and the note of an absence are not read.
    db.absenceRecord.findMany({ where: { ...mine, status: "APPROVED", startsOn: { lte: addDays(weekStart, 6) }, endsOn: { gte: oldest } }, select: { userId: true, status: true, startsOn: true, endsOn: true } }),
    // Never `resultNote`: what the person wrote under «¿Qué pasó?» is only for them.
    db.workGoal.findMany({
      where: { ...mine, week: { in: weeks } }, orderBy: { createdAt: "asc" },
      select: { id: true, userId: true, week: true, kind: true, text: true, target: true, manual: true, refKind: true, refId: true, refLabel: true, fromGoalId: true, result: true, closedAt: true, closedRecorded: true, closedManual: true, closedCounted: true },
    }),
    // Never `note`. Of `figures` only what the closing kept about the session is read (keptOf), and nothing else leaves.
    db.workClose.findMany({ where: { ...mine, kind: "WEEK", day: { in: weeks } }, select: { userId: true, day: true, closedAt: true, figures: true } }),
    db.workGoal.groupBy({ by: ["userId"], where: mine, _min: { week: true } }),
  ]);
  const blocks = tasks.filter((k) => k.assigneeId && k.seriesDay && k.series?.userId === k.assigneeId);
  const sums = blocks.length ? await db.workEntry.groupBy({ by: ["taskId"], where: { taskId: { in: blocks.map((k) => k.id) }, kind: "TIME" }, _sum: { minutes: true } }) : [];
  const real = new Map(sums.map((s) => [s.taskId, s._sum.minutes ?? 0]));

  const rowsBy = group(series, (s) => s.userId), awayBy = group(away, (a) => a.userId), goalsBy = group(goals, (g) => at(g.userId, g.week));
  const blockBy = new Map(blocks.map((k) => [at(k.assigneeId!, k.seriesDay!), k]));
  const closeBy = new Map(closes.map((c) => [at(c.userId, c.day), c]));
  const firstGoalBy = new Map(firstGoal.map((f) => [f.userId, f._min.week]));

  // The objectives of the week in view: where each one comes from and where it goes on to.
  const shown = people.flatMap((p) => goalsBy.get(at(p.id, weekStart)) ?? []);
  const fromIds = shown.map((g) => g.fromGoalId).filter((x): x is string => !!x);
  const [next, before] = await Promise.all([
    shown.length ? db.workGoal.findMany({ where: { fromGoalId: { in: shown.map((g) => g.id) } }, select: { fromGoalId: true, week: true, userId: true } }) : Promise.resolve([]),
    fromIds.length ? db.workGoal.findMany({ where: { id: { in: fromIds } }, select: { id: true, week: true, userId: true } }) : Promise.resolve([]),
  ]);
  const goesTo = new Map(next.map((n) => [`${n.userId}|${n.fromGoalId}`, iso(n.week)])), cameFrom = new Map(before.map((n) => [`${n.userId}|${n.id}`, iso(n.week)]));

  // What is on record now is only asked for the people whose week in view was not closed with its figures kept.
  const live = new Map<string, GoalFacts>();
  const pending = people.filter((p) => { const c = closeBy.get(at(p.id, weekStart)); return (goalsBy.get(at(p.id, weekStart)) ?? []).some((g) => !(c && frozenProgress(g))); });
  await mapLimit(pending, 4, async (p) => { live.set(p.id, await (known?.get(p.id) ?? goalFacts(p.id, weekStart))); });

  return people.sort((a, b) => a.name.localeCompare(b.name, "es", { sensitivity: "base" }) || a.id.localeCompare(b.id)).map((p) => {
    const rows: CommitRow[] = rowsBy.get(p.id) ?? [], absences = awayBy.get(p.id) ?? [];
    const isAway = (d: Date) => absentOn(absences, d);
    const cell = (w: Date): TeamWeek => {
      const k = blockBy.get(at(p.id, w)), close = closeBy.get(at(p.id, w));
      // a closed week reads the time kept at its closing, as the person's own review does
      const kept = close ? keptOf(close.figures) : null;
      const time = kept ? { committed: kept.committed, real: kept.real, held: kept.held, state: kept.state, paused: kept.paused } : weekSession({ rows, block: k ? toBlock(k, real.get(k.id) ?? 0, w) : null, weekStart: w, today: now, away: isAway });
      return { ...time, week: iso(w), isCurrent: w.getTime() === thisWeek.getTime(), goals: (goalsBy.get(at(p.id, w)) ?? []).map((g) => (isResult(g.result) ? g.result : null)), closed: !!close, closedAt: close ? close.closedAt.toISOString() : null };
    };
    const closed = closeBy.get(at(p.id, weekStart)), facts = live.get(p.id) ?? NO_FACTS;
    const first = rows.length ? new Date(Math.min(...rows.map((r) => r.startsOn.getTime()))) : null, firstG = firstGoalBy.get(p.id);
    const earlier = new Set(historyWeeks(weeks.slice(1).map(iso), first, firstG ? [iso(firstG)] : []));
    return {
      id: p.id, name: p.name, role: p.role, week: cell(weekStart),
      goals: (goalsBy.get(at(p.id, weekStart)) ?? []).map((g) => {
        const fz = closed ? frozenProgress(g) : null;
        return {
          id: g.id, kind: g.kind, text: g.text, target: g.target, refLabel: g.refLabel, carried: !!g.fromGoalId, from: g.fromGoalId ? cameFrom.get(`${p.id}|${g.fromGoalId}`) ?? null : null, carriedTo: goesTo.get(`${p.id}|${g.id}`) ?? null,
          progress: fz ?? goalProgress(g, facts), frozen: !!fz, result: isResult(g.result) ? g.result : null,
        };
      }),
      history: weeks.slice(1).filter((w) => earlier.has(iso(w))).map(cell),
    };
  });
}

/** The leader's view of one week: one row per person in the viewer's scope, in alphabetical order. */
export async function teamMonday(viewer: Viewer, weekStart: Date, now: Date = today()): Promise<TeamMonday> {
  const scope = await mondayScope(viewer);
  const people = await readPeople(scope.ids.filter((id) => id !== viewer.id), weekStart, now);
  return { week: iso(weekStart), isCurrent: weekStart.getTime() === weekStartOf(now).getTime(), scope: scope.kind, people, counts: teamCounts(people.map((p) => p.week)) };
}

/** The person's own row, exactly as their leader, Dirección Comercial and Gerencia read it. */
export async function myMondayRow(userId: string, weekStart: Date, now: Date = today(), facts?: Promise<GoalFacts>): Promise<TeamPerson | null> {
  return (await readPeople([userId], weekStart, now, facts ? new Map([[userId, facts]]) : undefined))[0] ?? null;
}

/** The names of the people who lead this person (formal leader or leader of a team): beside Dirección Comercial
 *  and Gerencia, they are who reads the person's row. */
export async function mondayLeaders(personId: string): Promise<string[]> {
  const ids = await leaderIdsOf(personId);
  if (!ids.length) return [];
  const rows = await db.user.findMany({ where: { id: { in: ids }, active: true, role: { in: WORK_ROLES } }, select: { name: true } });
  return rows.map((r) => r.name).sort((a, b) => a.localeCompare(b, "es", { sensitivity: "base" }));
}
