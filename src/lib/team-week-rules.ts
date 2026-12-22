// MI DÍA & MI SEMANA, Part 5 (owner's document §28–§31): the leader's «Semana de mi equipo», the commercial function's
// week, the organisation's month and what SOLU could automate. Pure rules, no database.
// "La finalidad NO es controlar minuto a minuto a la persona." So: the leader sees how each person's week is PLANNED
// (capacity, load, hours by family), never a block, a minute or a timer; the Director and Gerencia see totals of
// the function and of the organisation. Every flag is a fact followed by a question, in a coach's tone (§27).
import { activityOf, FAMILIES, FAMILY, hm, type Family } from "./week-rules";

type Txt = { es: string; en: string };

/** Every threshold in one place (my defaults MT-xx, to confirm with the owner). */
export const TEAM_RULES = {
  /** a person's shares are read only with at least this much planned (4 h) */
  minScheduled: 240,
  /** building the future: under this share of the planned week is «poco», from this one up is recognised */
  futureLow: 15, futureGood: 30,
  /** delivering + administration at or above this share of the planned week */
  opsHigh: 50,
  /** the person's Top 5 by Eságara, as in «Mis Top 5» */
  topPerPerson: 5,
  /** automation: an activity is named from 1 h in the month; the commercial view names the first three */
  automationMin: 60, automationTop: 3,
} as const;

const T = TEAM_RULES;
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
const usd = (v: number, es: boolean) => `USD ${Math.round(v).toLocaleString(es ? "es-CO" : "en-US")}`;
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export type FamMinutes = Record<Family | "NONE", number>;
export const emptyFam = (): FamMinutes => ({ FUTURO: 0, CONVERTIR: 0, CUMPLIR: 0, CAJA: 0, RECURSOS: 0, NONE: 0 });

/** One person's week as the leader sees it: how it is planned, never what is in it. */
export type PersonLoad = {
  id: string; name: string;
  available: number; scheduled: number; reserve: number; free: number; over: number; reserveUsed: number;
  byFamily: FamMinutes;
  /** working days of the week the person is away (approved absence) */ awayDays: number;
  /** the person's Outlook meetings were counted ("read"), the person has no Outlook ("off"), or it could not be read */
  outlook: "read" | "off" | "failed";
};
/** A deal of the person's Top 5 by Eságara and the minutes the person gave it in the week. */
export type TopDeal = { dealId: string; code: string | null; account: string; esagara: number; minutes: number };

export const shareOf = (p: { byFamily: FamMinutes; scheduled: number }, f: Family) => pct(p.byFamily[f], p.scheduled);
/** Delivering and administration together: the operational load of a week. */
export const opsMinutes = (byFamily: FamMinutes) => byFamily.CUMPLIR + byFamily.RECURSOS;

export function teamTotals(people: PersonLoad[]) {
  const byFamily = emptyFam();
  for (const p of people) for (const k of Object.keys(byFamily) as (Family | "NONE")[]) byFamily[k] += p.byFamily[k];
  const sum = (k: "available" | "scheduled" | "reserve" | "free" | "over" | "reserveUsed") => people.reduce((s, p) => s + p[k], 0);
  return {
    people: people.length, available: sum("available"), scheduled: sum("scheduled"), reserve: sum("reserve"), free: sum("free"), over: sum("over"), reserveUsed: sum("reserveUsed"),
    overPeople: people.filter((p) => p.over > 0).length, unplannedPeople: people.filter((p) => p.scheduled === 0 && p.available > 0).length,
    byFamily,
  };
}
export type TeamTotals = ReturnType<typeof teamTotals>;

export type TeamFlag = { key: string; kind: "good" | "look"; personId: string; fact: Txt; ask: Txt; deals?: TopDeal[] };

/** «Lo que conviene mirar» (§28): a saturated person, little time building the future, too much operational load,
 *  big deals with no protected time, and a week not planned yet. Recognition first, then by how much it weighs. */
export function teamFlags(people: PersonLoad[], tops: Map<string, TopDeal[]>, current: boolean): TeamFlag[] {
  const good: TeamFlag[] = [], over: TeamFlag[] = [], deals: TeamFlag[] = [], future: TeamFlag[] = [], ops: TeamFlag[] = [], empty: TeamFlag[] = [];
  const week = { es: current ? "esta semana" : "en esa semana", en: current ? "this week" : "that week" };
  for (const p of people) {
    const n = p.name;
    if (p.over > 0) {
      over.push({ key: `over:${p.id}`, kind: "look", personId: p.id,
        fact: { es: `${n} tiene comprometidas ${hm(p.scheduled)} sobre ${hm(p.available)} disponibles ${week.es}.`, en: `${n} has ${hm(p.scheduled)} committed against ${hm(p.available)} available ${week.en}.` },
        ask: { es: `¿Hay algo de la semana de ${n} que se pueda mover, delegar o acortar?`, en: `Is there something in ${n}'s week that could be moved, delegated or shortened?` } });
    }
    const all = tops.get(p.id) ?? [], gaps = all.filter((d) => d.minutes === 0);
    // A week with no blocks yet is one conversation: its big deals go with it instead of a second note.
    if (p.scheduled === 0) {
      const g = gaps.length;
      if (p.available > 0) empty.push({ key: `empty:${p.id}`, kind: "look", personId: p.id,
        fact: g
          ? { es: `${n} todavía no tiene bloques ${week.es}, y ${g === 1 ? "su negocio más grande por Eságara espera" : `sus ${g} negocios más grandes por Eságara esperan`} tiempo.`, en: `${n} has no blocks yet ${week.en}, and ${g === 1 ? "the biggest deal by Eságara is" : `the ${g} biggest deals by Eságara are`} waiting for time.` }
          : { es: `${n} todavía no tiene bloques ${week.es}.`, en: `${n} has no blocks yet ${week.en}.` },
        ask: { es: "¿Conviene planearla juntos?", en: "Would it help to plan it together?" }, ...(g ? { deals: gaps } : {}) });
      continue;
    }
    if (gaps.length) {
      const total = all.length, g = gaps.length;
      const fact: Txt = total === 1
        ? { es: `El negocio más grande de ${n} por Eságara no tiene tiempo ${week.es}.`, en: `${n}'s biggest deal by Eságara has no time ${week.en}.` }
        : g === total
          ? { es: `Ninguno de los ${total} negocios más grandes de ${n} por Eságara tiene tiempo ${week.es}.`, en: `None of ${n}'s ${total} biggest deals by Eságara has time ${week.en}.` }
          : { es: `${g} de los ${total} negocios más grandes de ${n} por Eságara no ${plural(g, "tiene", "tienen")} tiempo ${week.es}.`, en: `${g} of ${n}'s ${total} biggest deals by Eságara ${g === 1 ? "has" : "have"} no time ${week.en}.` };
      deals.push({ key: `deals:${p.id}`, kind: "look", personId: p.id, fact,
        ask: { es: g === 1 ? "¿Vale la pena reservarle tiempo?" : "¿Cuáles merecen tiempo protegido?", en: g === 1 ? "Is it worth reserving time for it?" : "Which of them deserve protected time?" },
        deals: gaps });
    }
    if (p.scheduled < T.minScheduled) continue;
    const fut = shareOf(p, "FUTURO");
    if (fut >= T.futureGood) good.push({ key: `good:${p.id}`, kind: "good", personId: p.id,
      fact: { es: `${n} tiene ${fut} % de su semana planeada para construir futuro (${hm(p.byFamily.FUTURO)} de ${hm(p.scheduled)}).`, en: `${n} has ${fut} % of the week planned for building the future (${hm(p.byFamily.FUTURO)} of ${hm(p.scheduled)}).` },
      ask: { es: `¿Hay algo de la forma de planear de ${n} que le sirva al resto del equipo?`, en: `Is there something in how ${n} plans that would help the rest of the team?` } });
    else if (fut < T.futureLow) future.push({ key: `future:${p.id}`, kind: "look", personId: p.id,
      fact: { es: `${n} tiene ${fut} % de su semana planeada para construir futuro (${hm(p.byFamily.FUTURO)} de ${hm(p.scheduled)}).`, en: `${n} has ${fut} % of the week planned for building the future (${hm(p.byFamily.FUTURO)} of ${hm(p.scheduled)}).` },
      ask: { es: "¿Le ayudaría proteger tiempo para construir futuro?", en: `Would protecting time for building the future help ${n}?` } });
    const op = pct(opsMinutes(p.byFamily), p.scheduled);
    if (op >= T.opsHigh) ops.push({ key: `ops:${p.id}`, kind: "look", personId: p.id,
      fact: { es: `El ${op} % de la semana planeada de ${n} es cumplir y administración (${hm(opsMinutes(p.byFamily))} de ${hm(p.scheduled)}).`, en: `${op} % of ${n}'s planned week is delivering and administration (${hm(opsMinutes(p.byFamily))} of ${hm(p.scheduled)}).` },
      ask: { es: `¿Hay algo que otra persona, o SOLU, podría hacer por ${n}?`, en: `Is there something another person, or SOLU, could do for ${n}?` } });
  }
  const bestGood = good.sort((a, b) => shareOf(people.find((p) => p.id === b.personId)!, "FUTURO") - shareOf(people.find((p) => p.id === a.personId)!, "FUTURO")).slice(0, 1);
  const by = (k: (p: PersonLoad) => number) => (a: TeamFlag, b: TeamFlag) => k(people.find((p) => p.id === b.personId)!) - k(people.find((p) => p.id === a.personId)!);
  const gapEsagara = (p: PersonLoad) => (tops.get(p.id) ?? []).filter((d) => d.minutes === 0).reduce((s, d) => s + d.esagara, 0);
  return [
    ...bestGood,
    ...over.sort(by((p) => p.over)),
    ...deals.sort(by(gapEsagara)),
    ...future.sort(by((p) => -shareOf(p, "FUTURO"))),
    ...ops.sort(by((p) => pct(opsMinutes(p.byFamily), p.scheduled))),
    ...empty,
  ];
}

// ---------- What SOLU could automate (§31) ----------

/** Activities whose work is documents, data entry, confirmations, reconciliations and follow-up of paperwork: where
 *  SOLU could do part of the work. Relationships, decisions, negotiation, visits, planning and learning are not here.
 *  (My default MT-xx: the owner confirms or changes the list.) */
export const AUTOMATION_CANDIDATES = new Set([
  "liquidacion", "envio-propuesta", "revision-oc",
  "pedido-proveedor", "confirmacion-proveedor", "seguimiento-proveedor", "coordinacion-compra", "importacion", "logistica", "transportadora", "tcc", "dhl", "despacho", "remision", "factura-entrega", "migo", "numero-entrada", "remisiones-pendientes",
  "facturacion", "radicacion", "confirmacion-factura", "seguimiento-pago", "recaudo", "notas-credito", "conciliaciones",
  "anticipos", "saldos", "diferencias", "documentacion", "revision-administrativa",
]);

export type TimeEntry = { minutes: number; activity: string | null; family: Family | null; userId: string; role: string; taskId: string };
export type ActivityRow = { key: string | null; family: Family | null; minutes: number; people: number; blocks: number; byRole: Record<string, number>; candidate: boolean };

/** Real minutes by activity (an activity left empty is one row of its own), with who and how many blocks. */
export function activityRows(entries: TimeEntry[]): ActivityRow[] {
  const rows = new Map<string, { key: string | null; family: Family | null; minutes: number; people: Set<string>; blocks: Set<string>; byRole: Record<string, number> }>();
  for (const e of entries) {
    if (!e.minutes) continue;
    const act = activityOf(e.activity);
    const id = act ? act.key : "-";
    const r = rows.get(id) ?? { key: act ? act.key : null, family: act ? act.family : null, minutes: 0, people: new Set(), blocks: new Set(), byRole: {} };
    r.minutes += e.minutes; r.people.add(e.userId); r.blocks.add(e.taskId); r.byRole[e.role] = (r.byRole[e.role] ?? 0) + e.minutes;
    rows.set(id, r);
  }
  return [...rows.values()].map((r) => ({ key: r.key, family: r.family, minutes: r.minutes, people: r.people.size, blocks: r.blocks.size, byRole: r.byRole, candidate: !!r.key && AUTOMATION_CANDIDATES.has(r.key) }))
    .sort((a, b) => (a.key == null ? 1 : 0) - (b.key == null ? 1 : 0) || b.minutes - a.minutes);
}

/** The document's sentences: «La elaboración manual de remisiones representó 96 horas este mes.» Only candidates,
 *  only from `automationMin`, most hours first. */
export function automationInsights(rows: ActivityRow[], when: Txt, top: number = T.automationTop): { key: string; fact: Txt; ask: Txt }[] {
  return rows.filter((r) => r.candidate && r.minutes >= T.automationMin).slice(0, top).map((r) => {
    const a = activityOf(r.key)!;
    return {
      key: r.key!,
      fact: {
        es: `«${a.es}» tomó ${hm(r.minutes)} ${when.es}, entre ${plural(r.people, "1 persona", `${r.people} personas`)} (${plural(r.blocks, "1 bloque", `${r.blocks} bloques`)}).`,
        en: `“${a.en}” took ${hm(r.minutes)} ${when.en}, among ${plural(r.people, "1 person", `${r.people} people`)} (${plural(r.blocks, "1 block", `${r.blocks} blocks`)}).`,
      },
      ask: { es: "¿Qué parte de esto podría hacer SOLU?", en: "What part of this could SOLU do?" },
    };
  });
}

// ---------- Where time goes and what is lost (§30) ----------

/** Share of the time in each family. Real time when there is some; otherwise what was planned. */
export function orgShares(real: FamMinutes, planned: FamMinutes) {
  const fams = (m: FamMinutes) => FAMILIES.reduce((s, f) => s + m[f], 0);
  const basis: "real" | "planned" = fams(real) > 0 ? "real" : "planned";
  const m = basis === "real" ? real : planned, total = fams(m);
  return { basis, total, share: Object.fromEntries(FAMILIES.map((f) => [f, pct(m[f], total)])) as Record<Family, number> };
}

export type Waste = { real: number; unplanned: number; unneededBlocks: number; unneededMinutes: number; moves: number; blocked: number; waiting: number; decision: number; noActivity: number };

const WASTE_ASK: Record<"unplanned" | "unneeded" | "moves" | "stopped", Txt> = {
  unplanned: { es: "¿Qué urgencias se repiten y se podrían planear?", en: "Which urgencies keep coming back and could be planned?" },
  unneeded: { es: "¿Qué se está planeando que no hace falta?", en: "What is being planned that is not needed?" },
  moves: { es: "¿Qué hace que los bloques se muevan?", en: "What makes blocks move?" },
  stopped: { es: "¿Qué respuestas o decisiones se podrían conseguir antes?", en: "Which answers or decisions could be got sooner?" },
};

/** «¿Dónde hay desperdicio operativo?» as plain facts. Interruptions, planned time that was not needed, reschedules,
 *  work stopped waiting for someone. None of it is anybody's fault: they are places to look. */
export function wasteLines(w: Waste): { key: string; text: Txt; ask: Txt }[] {
  const out: { key: string; text: Txt; ask: Txt }[] = [];
  if (w.unplanned > 0) out.push({ key: "unplanned", text: { es: `Trabajo no planeado: ${hm(w.unplanned)}${w.real ? ` (${pct(w.unplanned, w.real)} % del tiempo registrado)` : ""}. Son urgencias e interrupciones que llegaron sin bloque.`, en: `Unplanned work: ${hm(w.unplanned)}${w.real ? ` (${pct(w.unplanned, w.real)} % of the time recorded)` : ""}. Urgencies and interruptions that came with no block.` }, ask: WASTE_ASK.unplanned });
  if (w.unneededBlocks > 0) out.push({ key: "unneeded", text: { es: `${plural(w.unneededBlocks, "1 bloque se cerró", `${w.unneededBlocks} bloques se cerraron`)} como «No fue necesario»: ${hm(w.unneededMinutes)} que estaban planeadas.`, en: `${plural(w.unneededBlocks, "1 block was", `${w.unneededBlocks} blocks were`)} closed as “Not needed”: ${hm(w.unneededMinutes)} that had been planned.` }, ask: WASTE_ASK.unneeded });
  if (w.moves > 0) out.push({ key: "moves", text: { es: `${plural(w.moves, "1 reprogramación", `${w.moves} reprogramaciones`)} de bloques.`, en: `${plural(w.moves, "1 reschedule", `${w.moves} reschedules`)} of blocks.` }, ask: WASTE_ASK.moves });
  const stopped = w.blocked + w.waiting + w.decision;
  if (stopped > 0) out.push({ key: "stopped", text: { es: `${plural(stopped, "1 bloque quedó", `${stopped} bloques quedaron`)} detenido${stopped === 1 ? "" : "s"} por otros: ${w.waiting} esperando a un tercero, ${w.decision} necesitando una decisión, ${w.blocked} bloqueado${w.blocked === 1 ? "" : "s"}.`, en: `${plural(stopped, "1 block was", `${stopped} blocks were`)} held up by others: ${w.waiting} waiting for a third party, ${w.decision} needing a decision, ${w.blocked} blocked.` }, ask: WASTE_ASK.stopped });
  return out;
}

/** Families a page shows by name (the fifth is «Recursos y administración»). */
export const famLabel = (f: Family | "NONE", es: boolean) => (f === "NONE" ? (es ? "Sin familia" : "No family") : es ? FAMILY[f].name.es : FAMILY[f].name.en);
export { pct as sharePct, usd as usdText };
