import type { Need } from "./midia";
import type { Week, WeekBlock, WeekDay, WeekFixed } from "./week";
import { forToday, oneperDeal, pickMatters, type MatterLevel, type MatterPick } from "./day-rules";

// MI DÍA: today, read from the same week Mi semana shows (owner's document «Mi Día & Mi Semana», §15–§22). Nothing
// is read twice and nothing is typed again: today's hours are the week's blocks and meetings of today, and the
// matters of the day are chosen among what SOLU already follows.

export type DayView = {
  date: string; weekStart: string; nowMin: number | null; off: WeekDay["off"]; trip: string | null;
  /** today's blocks: by hour first, then the ones with no hour yet */
  blocks: WeekBlock[]; fixed: WeekFixed[];
  /** blocks of earlier days of this week that are still open */
  late: WeekBlock[];
  tomorrow: { date: string; blocks: WeekBlock[]; fixed: WeekFixed[] } | null;
  /** minutes: what the day has to give, what was planned on it and what was really worked today */
  available: number; planned: number; real: number; open: number; closed: number;
  running: Week["running"]; people: Week["people"];
};

const byHour = (a: { start: number | null; title: string }, b: { start: number | null; title: string }) => (a.start ?? 1e9) - (b.start ?? 1e9) || a.title.localeCompare(b.title);

/** Today inside this week. Null when the week given is not the current one. */
export function dayView(week: Week): DayView | null {
  const k = week.days.findIndex((d) => d.today);
  if (k < 0) return null;
  const d = week.days[k], next = week.days[k + 1];
  const blocks = week.blocks.filter((b) => b.day === d.day).sort(byHour);
  return {
    date: d.day, weekStart: week.start, nowMin: week.nowMin, off: d.off, trip: d.trip,
    blocks, fixed: week.fixed.filter((f) => f.day === d.day).sort(byHour),
    late: week.blocks.filter((b) => b.day < d.day && !b.done).sort((a, b) => a.day.localeCompare(b.day) || byHour(a, b)),
    tomorrow: next ? { date: next.day, blocks: week.blocks.filter((b) => b.day === next.day && !b.done).sort(byHour), fixed: week.fixed.filter((f) => f.day === next.day).sort(byHour) } : null,
    available: d.available, planned: d.scheduled, real: d.real, open: blocks.filter((b) => !b.done).length, closed: blocks.filter((b) => b.done).length,
    running: week.running, people: week.people,
  };
}

export type Matter = MatterPick & ({ kind: "need"; need: Need } | { kind: "sug"; s: Week["suggestions"][number] });

const DAY = 864e5;
const NEED_LEVEL: Record<Need["tone"], MatterLevel> = { risk: 0, move: 1, clarity: 2 };
const SUG_LEVEL: Record<"risk" | "attn" | "info", MatterLevel> = { risk: 0, attn: 1, info: 2 };

/** «Tus asuntos de hoy»: seven at most, by family. They come from two places SOLU already keeps: the situations
 *  that need the person today (with their cards and quick actions) and what Mi semana suggests that today needs.
 *  A Need appears once: where a situation already speaks of it, the suggestions about the same Need stay out. */
export function mattersOf(needs: Need[], suggestions: Week["suggestions"], now: Date): { top: Matter[]; rest: Matter[] } {
  const fromNeeds: Matter[] = needs.map((n) => ({ kind: "need", need: n, key: n.key, family: n.family, level: NEED_LEVEL[n.tone], in: Math.round((n.at - now.getTime()) / DAY), dealId: n.dealId ?? null, tie: 0 }));
  const taken = new Set(needs.map((n) => n.dealId).filter((x): x is string => !!x));
  const ids = new Set(needs.map((n) => n.key.slice(n.key.indexOf("-") + 1)));
  const fromWeek: Matter[] = oneperDeal(
    suggestions
      .filter((s) => forToday(s) && !(s.dealId && taken.has(s.dealId)) && !s.key.split(":").some((p) => ids.has(p)))
      .map((s) => ({ kind: "sug" as const, s, key: s.key, family: s.family, level: SUG_LEVEL[s.tone], in: s.in, dealId: s.dealId ?? null, tie: 1 })),
  );
  return pickMatters([...fromNeeds, ...fromWeek]);
}
