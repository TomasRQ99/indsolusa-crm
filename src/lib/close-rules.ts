// MI CIERRE (owner's document «Mi Día & Mi Semana», 2026-12-21, §23–§27). Pure rules, no database: what the closing
// of the day counts, which moves SOLU offers for tomorrow, and the improvement opportunities of the week.
// "El objetivo es aprender." Every opportunity is a fact of the person's own record followed by a question: nothing
// is an order, nothing compares a person with anyone else, and a figure that went over is never painted red (§26–§27).
import { FAMILIES, FAMILY, hm, type Family } from "./week-rules";

type Txt = { es: string; en: string };

/** Every threshold in one place (my defaults MC-xx, to confirm with the owner). */
export const CLOSE_RULES = {
  /** weeks of the person's own history the averages use (fewer while the person is newer) */
  avgWeeks: 8,
  /** at least this much real time told in the week before SOLU speaks of shares of time */
  minRealForShare: 240,
  /** construir futuro below this % of the real time is low (document §26 example: 8 %) */
  futureShareLow: 15,
  /** above / below the person's own average by these ratios */
  aboveAvg: 1.3, belowAvg: 0.75,
  /** an activity took this much more real time per block than its average, with enough blocks on both sides */
  paceRatio: 1.3, paceMinNow: 2, paceMinBefore: 4,
  /** a family took this much more real time than planned: ratio and minutes */
  overPlanRatio: 1.3, overPlanMin: 60,
  /** this many rescheduled blocks in a week */
  movedMany: 4,
  /** channels: window in days, how soon after a contact a new Need counts, contacts needed, ratio between channels */
  channelDays: 90, needAfterDays: 14, channelMin: 5, channelRatio: 1.5,
  /** at most this many opportunities at once */
  maxInsights: 3,
  /** tomorrow: 3 to 5 moves */
  tomorrowMin: 3, tomorrowMax: 5,
} as const;

const R = CLOSE_RULES;
const n1 = (v: number, es: boolean) => v.toLocaleString(es ? "es-CO" : "en-US", { maximumFractionDigits: 1 });
const usd = (v: number, es: boolean) => `USD ${Math.round(v).toLocaleString(es ? "es-CO" : "en-US")}`;
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

// ---------- The day (document §23) ----------

export type CloseBlock = { id: string; done: boolean; result: string | null; unplanned: boolean; minutes: number };
export type DayTally = {
  /** blocks planned for the day: the ones on it now, plus the ones moved away from it today */
  planned: number;
  /** closed with a result other than «No fue necesario» */
  executed: number;
  unneeded: number;
  /** rescheduled to another day */
  moved: number;
  /** still open on the day */
  open: number;
  /** work told afterwards, not planned */
  unplanned: number;
  /** minutes planned, and minutes really worked that day on any block */
  plannedMin: number; real: number;
};

/** «Planeado · Ejecutado · Tiempo utilizado». A block moved to another day still counts as planned for this one, and
 *  as rescheduled, so moving work is visible without being a mark against anyone. */
export function tallyDay(blocks: CloseBlock[], movedAway: number, real: number): DayTally {
  const planned = blocks.filter((b) => !b.unplanned);
  return {
    planned: planned.length + movedAway,
    executed: planned.filter((b) => b.done && b.result !== "UNNEEDED").length,
    unneeded: planned.filter((b) => b.done && b.result === "UNNEEDED").length,
    moved: movedAway,
    open: planned.filter((b) => !b.done).length,
    unplanned: blocks.filter((b) => b.unplanned).length,
    plannedMin: planned.reduce((s, b) => s + b.minutes, 0),
    real,
  };
}

/** The four summaries of §23, each tied to its family of work. */
export const CLOSE_AREAS: { key: Exclude<Family, "RECURSOS">; name: Txt }[] = [
  { key: "FUTURO", name: { es: "Futuro construido", en: "Future built" } },
  { key: "CONVERTIR", name: { es: "Negocios movidos", en: "Deals moved" } },
  { key: "CUMPLIR", name: { es: "Compromisos cumplidos", en: "Commitments kept" } },
  { key: "CAJA", name: { es: "Dinero movido", en: "Money moved" } },
];

// ---------- Tomorrow: 3 to 5 moves (document §23) ----------

export type Tone = "risk" | "attn" | "info";
export type MoveIn = {
  key: string; kind: "block" | "sug"; title: string; detail: string; family: Family | null; tone: Tone;
  /** days from today the matter is for (suggestions), null = no date */ in: number | null;
  /** minute of the day it is planned at (blocks) */ start: number | null; href: string | null;
};
const RANK: Record<Tone, number> = { risk: 0, attn: 1, info: 2 };

/** What SOLU offers for the next working day, `gap` days away (1, or 3 on a Friday). First what puts a result at
 *  risk and is due by then, then what is already planned for that day, then the rest due by then, then what has no
 *  date but needs a move. If none of them builds the future and something that does is waiting, it takes the last
 *  place: tomorrow's business comes from today's future. */
export function pickTomorrow(blocks: MoveIn[], sugs: MoveIn[], gap: number, max: number = R.tomorrowMax): MoveIn[] {
  const bySug = (a: MoveIn, b: MoveIn) => RANK[a.tone] - RANK[b.tone] || (a.in ?? 1e9) - (b.in ?? 1e9) || a.title.localeCompare(b.title);
  const due = sugs.filter((s) => s.in != null && s.in <= gap).sort(bySug);
  const planned = [...blocks].sort((a, b) => (a.start ?? 1e9) - (b.start ?? 1e9) || a.title.localeCompare(b.title));
  const undated = sugs.filter((s) => s.in == null && s.tone !== "info").sort(bySug);
  const order = [...due.filter((s) => s.tone === "risk"), ...planned, ...due.filter((s) => s.tone !== "risk"), ...undated];
  const seen = new Set<string>();
  const picks = order.filter((m) => (seen.has(m.key) ? false : (seen.add(m.key), true))).slice(0, max);
  if (max > 0 && !picks.some((m) => m.family === "FUTURO")) {
    const fut = [...planned, ...[...sugs].sort(bySug)].find((m) => m.family === "FUTURO");
    if (fut && picks.length < max) picks.push(fut);
    else if (fut) {
      // It takes the place of the last one that does not put a result at risk.
      let k = picks.length - 1;
      for (let j = picks.length - 1; j >= 0; j--) if (picks[j].tone !== "risk") { k = j; break; }
      picks[k] = fut;
    }
  }
  return picks;
}

// ---------- The week (document §25) ----------

export const OUTCOMES = ["needs", "proposals", "presentations", "decisions", "won", "esagara", "deliveries", "invoiced", "collected"] as const;
export type OutcomeKey = (typeof OUTCOMES)[number];
export const OUTCOME: Record<OutcomeKey, { name: Txt; money: boolean }> = {
  needs: { name: { es: "Necesidades generadas", en: "Needs created" }, money: false },
  proposals: { name: { es: "Propuestas enviadas", en: "Proposals sent" }, money: false },
  presentations: { name: { es: "Presentaciones", en: "Presentations" }, money: false },
  decisions: { name: { es: "Decisiones del cliente", en: "Customer decisions" }, money: false },
  won: { name: { es: "Negocios ganados", en: "Deals won" }, money: false },
  esagara: { name: { es: "Eságara ganada", en: "Eságara won" }, money: true },
  deliveries: { name: { es: "Entregas", en: "Deliveries" }, money: false },
  invoiced: { name: { es: "Facturación", en: "Invoicing" }, money: true },
  collected: { name: { es: "Recaudo", en: "Collected" }, money: true },
};
export const outcomeText = (k: OutcomeKey, v: number, es: boolean) => (OUTCOME[k].money ? usd(v, es) : n1(v, es));

/** How many past weeks the average can use: the person's own weeks in SOLU, at most `avgWeeks`. 0 = no average yet. */
export function weeksBack(weekStart: Date, joined: Date) {
  return Math.max(0, Math.min(R.avgWeeks, Math.floor((weekStart.getTime() - joined.getTime()) / (7 * 864e5))));
}

/** A figure against the person's own average: "↑", "↓" or "≈"; null when there is no average to compare with. */
export function versusAvg(v: number, avg: number | null): "up" | "down" | "same" | null {
  if (avg == null) return null;
  if (avg === 0) return v > 0 ? "up" : "same";
  return v >= avg * R.aboveAvg ? "up" : v <= avg * R.belowAvg ? "down" : "same";
}

export type Pace = { key: string; es: string; en: string; /** minutes per block */ now: number; nowBlocks: number; before: number; beforeBlocks: number };
export type Channel = { key: "visitas" | "reuniones" | "llamadas" | "correos"; contacts: number; needs: number };
export const CHANNEL: Record<Channel["key"], { name: Txt; activity: string }> = {
  visitas: { name: { es: "visitas presenciales", en: "in-person visits" }, activity: "visitas" },
  reuniones: { name: { es: "reuniones", en: "meetings" }, activity: "reuniones-virtuales" },
  llamadas: { name: { es: "llamadas", en: "calls" }, activity: "llamadas" },
  correos: { name: { es: "correos", en: "emails" }, activity: "correos" },
};

export type WeekFacts = {
  plannedBy: Record<Family, number>; realBy: Record<Family, number>; realTotal: number; unplannedReal: number; bufferPct: number; moved: number;
  outcomes: Record<OutcomeKey, number>; avg: Record<OutcomeKey, number> | null;
  pace: Pace[]; channels: Channel[];
};
/** `act`: what the opportunity offers to do · protect = two blocks next week for the family (and activity) named ·
 *  reserve = Mi perfil, the reserve for urgencies · plan = next week in Mi semana. */
export type Insight = { key: string; kind: "good" | "look"; fact: Txt; ask: Txt; act?: { kind: "protect"; family: Family; activity: string | null } | { kind: "reserve" } | { kind: "plan" } };

/** «Oportunidades de mejora» (§26) told as questions (§27). Recognition comes first, then at most two things worth
 *  a look, three in all. Each one needs enough of the person's own history to be fair; with too little, nothing is
 *  said rather than something wrong. */
export function weekInsights(f: WeekFacts): Insight[] {
  const look: Insight[] = [];
  const good: Insight[] = [];
  const fam = (k: Family) => FAMILY[k].name;

  // R1 · Construir futuro is getting little time (and, when it shows, fewer new Needs than usual).
  if (f.realTotal >= R.minRealForShare) {
    const share = pct(f.realBy.FUTURO, f.realTotal);
    if (share < R.futureShareLow) {
      const avgNeeds = f.avg?.needs ?? null;
      const fewer = avgNeeds != null && avgNeeds >= 1 && f.outcomes.needs <= avgNeeds * R.belowAvg;
      look.push({
        key: "future-share", kind: "look",
        fact: {
          es: `Dedicaste ${share} % de tu tiempo a construir futuro.${fewer ? ` Tu generación de nuevas Necesidades viene por debajo de tu promedio (${n1(f.outcomes.needs, true)} esta semana; tu promedio es ${n1(avgNeeds!, true)}).` : ""}`,
          en: `You gave ${share} % of your time to building the future.${fewer ? ` Your new Needs are below your average (${n1(f.outcomes.needs, false)} this week; your average is ${n1(avgNeeds!, false)}).` : ""}`,
        },
        ask: { es: "¿Valdría la pena proteger dos bloques para construir futuro la próxima semana?", en: "Would it be worth protecting two blocks for building the future next week?" },
        act: { kind: "protect", family: "FUTURO", activity: null },
      });
    }
  }

  // R6 · One channel brings more new Needs than the others (last 90 days).
  const ready = f.channels.filter((c) => c.contacts >= R.channelMin).map((c) => ({ ...c, rate: c.needs / c.contacts })).sort((a, b) => b.rate - a.rate);
  if (ready.length >= 2 && ready[0].needs >= 2 && ready[0].rate >= ready[1].rate * R.channelRatio) {
    const [a, b] = ready;
    good.push({
      key: `channel-${a.key}`, kind: "good",
      fact: {
        es: `Tus ${CHANNEL[a.key].name.es} están generando más Necesidades que otros canales: ${pct(a.needs, a.contacts)} % terminaron en una Necesidad nueva en ${R.needAfterDays} días, frente a ${pct(b.needs, b.contacts)} % de tus ${CHANNEL[b.key].name.es} (últimos ${R.channelDays} días).`,
        en: `Your ${CHANNEL[a.key].name.en} are bringing more Needs than other channels: ${pct(a.needs, a.contacts)} % ended in a new Need within ${R.needAfterDays} days, against ${pct(b.needs, b.contacts)} % of your ${CHANNEL[b.key].name.en} (last ${R.channelDays} days).`,
      },
      ask: { es: `¿Valdría la pena proteger dos bloques adicionales de ${CHANNEL[a.key].name.es} la próxima semana?`, en: `Would it be worth protecting two more blocks of ${CHANNEL[a.key].name.en} next week?` },
      act: { kind: "protect", family: "FUTURO", activity: CHANNEL[a.key].activity },
    });
  }

  // R3 · An activity is taking longer per block than the person's own average.
  const slow = f.pace
    .filter((p) => p.nowBlocks >= R.paceMinNow && p.beforeBlocks >= R.paceMinBefore && p.before > 0 && p.now >= p.before * R.paceRatio)
    .sort((a, b) => b.now / b.before - a.now / a.before)[0];
  if (slow) {
    const more = Math.round((slow.now / slow.before - 1) * 100);
    look.push({
      key: `pace-${slow.key}`, kind: "look",
      fact: { es: `Tus bloques de «${slow.es}» están tomando ${more} % más tiempo que tu promedio (${hm(slow.now)} por bloque frente a ${hm(slow.before)}).`, en: `Your «${slow.en}» blocks are taking ${more} % more time than your average (${hm(slow.now)} per block against ${hm(slow.before)}).` },
      ask: { es: "¿Hay algo que los esté frenando, o conviene reservarles más tiempo al planear?", en: "Is something slowing them down, or is it worth giving them more time when you plan?" },
    });
  }

  // R2 · A family took clearly more real time than planned.
  const over = FAMILIES
    .map((k) => ({ k, plan: f.plannedBy[k], real: f.realBy[k] }))
    .filter((x) => x.plan > 0 && x.real >= x.plan * R.overPlanRatio && x.real - x.plan >= R.overPlanMin)
    .sort((a, b) => b.real - b.plan - (a.real - a.plan))[0];
  if (over) {
    look.push({
      key: `over-${over.k}`, kind: "look",
      fact: { es: `${fam(over.k).es} tomó ${hm(over.real - over.plan)} más de lo que planeaste (${hm(over.real)} frente a ${hm(over.plan)}).`, en: `${fam(over.k).en} took ${hm(over.real - over.plan)} more than you planned (${hm(over.real)} against ${hm(over.plan)}).` },
      ask: { es: "¿Conviene reservarle más tiempo la próxima semana, para que no le quite espacio a lo demás?", en: "Is it worth giving it more time next week, so it does not take room from the rest?" },
      act: { kind: "plan" },
    });
  }

  // R4 · Work that was not planned took more than the reserve for urgencies.
  if (f.realTotal >= R.minRealForShare) {
    const share = pct(f.unplannedReal, f.realTotal);
    if (share > f.bufferPct) {
      look.push({
        key: "unplanned", kind: "look",
        fact: { es: `El trabajo no planeado ocupó ${share} % de tu tiempo; tu reserva para urgencias es ${f.bufferPct} %.`, en: `Work that was not planned took ${share} % of your time; your reserve for urgencies is ${f.bufferPct} %.` },
        ask: { es: "¿Vale la pena subir tu reserva en Mi perfil, o hay urgencias que se repiten y se podrían prevenir?", en: "Is it worth raising your reserve in My profile, or are there urgencies that repeat and could be prevented?" },
        act: { kind: "reserve" },
      });
    }
  }

  // R5 · Many blocks were rescheduled.
  if (f.moved >= R.movedMany) {
    look.push({
      key: "moved", kind: "look",
      fact: { es: `Reprogramaste ${f.moved} bloques esta semana.`, en: `You rescheduled ${f.moved} blocks this week.` },
      ask: { es: "¿Hubo algo que se repitió, o la semana se planeó más llena de lo que cabía?", en: "Did something keep coming back, or was the week planned fuller than it could hold?" },
      act: { kind: "plan" },
    });
  }

  // R7 · Recognition: a result clearly above the person's own average.
  if (f.avg) {
    for (const k of ["needs", "won", "esagara", "collected"] as const) {
      const avg = f.avg[k];
      if (avg > 0 && (OUTCOME[k].money || avg >= 1) && f.outcomes[k] >= avg * R.aboveAvg) {
        good.push({
          key: `above-${k}`, kind: "good",
          fact: { es: `${OUTCOME[k].name.es}: ${outcomeText(k, f.outcomes[k], true)}, por encima de tu promedio de ${outcomeText(k, avg, true)}.`, en: `${OUTCOME[k].name.en}: ${outcomeText(k, f.outcomes[k], false)}, above your average of ${outcomeText(k, avg, false)}.` },
          ask: { es: "¿Qué hiciste distinto esta semana que valga la pena repetir?", en: "What did you do differently this week that is worth repeating?" },
        });
        break;
      }
    }
  }

  const out = [...good.slice(0, 1), ...look].slice(0, R.maxInsights);
  for (const g of good.slice(1)) if (out.length < R.maxInsights) out.push(g);
  return out;
}

/** The mark of the blocks «Proteger 2 bloques» made for a family (and activity) in a week, so they are not made twice. */
export const protectKey = (family: string, activity: string | null, week: string) => `protect:${family}:${activity ?? "-"}:${week}`;

/** Planned and real minutes by family, for the chart of the week: only families with something on either side. */
export function familyRows(plannedBy: Record<Family, number>, realBy: Record<Family, number>) {
  return FAMILIES.map((k) => ({ k, plan: plannedBy[k] ?? 0, real: realBy[k] ?? 0 })).filter((r) => r.plan > 0 || r.real > 0);
}
