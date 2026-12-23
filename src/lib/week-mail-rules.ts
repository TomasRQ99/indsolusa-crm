// MI SEMANA POR CORREO (owner, 2026-12-23, `Prompt-CRM-Weekly-Emails.md`, Email 1): at the end of each week SOLU
// sends every person their own week, "with as much useful data as possible, and what to do next. Useful means
// someone can act on it. Put the most important things first and link the rest; do not send a wall of numbers."
//
// Pure rules, no database: when the email is due for a person, whether there is anything to tell, what goes first,
// and how it reads (HTML that Outlook and a phone both show well, and a plain-text version). Every figure is one
// SOLU already has on record and calculates itself; a section with nothing on record is left out. Nothing is told
// as a fault, no person is set beside another, and no meaning is carried by colour alone: each mark has its word.
// This email has no AI: «lo que hiciste bien y una mejora» comes from the fixed rules of «Cierre de la semana».
import { OUTCOME, OUTCOMES, familyRows, versusAvg, type Insight, type OutcomeKey } from "./close-rules";
import { closeMinutes } from "./day-mail-rules";
import { LIST, RESULT, UNCONFIRMED, lastWorkDay, reviewProgressText, reviewTime, tallyText, type GoalResult, type Progress, type SessionState } from "./monday-rules";
import { whenText } from "./panorama-rules";
import { usdMoney } from "./sales-budget-rules";
import { FAMILY, hm, iso, weekStartOf, type Family } from "./week-rules";

type Txt = { es: string; en: string };
const DAY = 864e5;

/** The switch for the whole team and the people who stopped their own are kept under this key (MarketSetting, versioned). */
export const WEEK_MAIL_KEY = "weekMail";
/** Where the person sees the email on screen, sends it to themselves and stops it. */
export const WEEK_MAIL_PATH = "/mi-plan/correo-semanal";
/** The name of that screen, as the menu of the search bar and the foot of the email say it. */
export const WEEK_MAIL_NAME: Txt = { es: "Mi semana por correo", en: "My week by email" };
/** The record of a send: this email is "OWN" (each person's week). The leader's report, a later delivery, is another kind. */
export const WEEK_MAIL_OWN = "OWN";

export const WEEK_MAIL = {
  /** «Necesita tu atención»: up to five, by impact. */
  attention: 5,
  /** «Oportunidades»: up to three of each list. */
  perList: 3,
  /** «Fechas importantes» of next week. */
  dates: 5,
  /** A send that clearly failed is tried again by the worker up to this many times in all. */
  tries: 3,
  /** A record left as «enviando» for longer than this: the server stopped in the middle and nobody knows whether it went out. */
  stuckMinutes: 15,
  /** «Una mejora»: the Monday session took clearly less than the time committed — under this part of it. */
  shortSession: 0.75,
} as const;

// ---------- The switch ----------

/** `own`: Email 1 for the whole team. `off`: the people who stopped their own. `by` / `at`: who last changed the
 *  switch for the team, and when (a person stopping their own does not count). `team`: Email 2, the report for
 *  whoever leads people and for Gerencia, with its own `teamBy` / `teamAt`. */
export type WeekMailSettings = { own: boolean; off: string[]; by: string | null; at: string | null; team: boolean; teamBy: string | null; teamAt: string | null };
/** Both start off: Gerencia turns each one on separately after seeing its screen (owner's document, «Sending»). */
export const DEFAULT_WEEK_MAIL: WeekMailSettings = { own: false, off: [], by: null, at: null, team: false, teamBy: null, teamAt: null };
export function readWeekMailSettings(v: unknown): WeekMailSettings {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return {
    own: typeof o.own === "boolean" ? o.own : DEFAULT_WEEK_MAIL.own,
    off: Array.isArray(o.off) ? [...new Set(o.off.filter((x): x is string => typeof x === "string" && x.length > 0))] : [],
    by: typeof o.by === "string" && o.by.trim() ? o.by.trim() : null,
    at: typeof o.at === "string" && !Number.isNaN(Date.parse(o.at)) ? o.at : null,
    team: typeof o.team === "boolean" ? o.team : DEFAULT_WEEK_MAIL.team,
    teamBy: typeof o.teamBy === "string" && o.teamBy.trim() ? o.teamBy.trim() : null,
    teamAt: typeof o.teamAt === "string" && !Number.isNaN(Date.parse(o.teamAt)) ? o.teamAt : null,
  };
}

// ---------- When it is due ----------

/** The company's calendar day (Bogotá, UTC−5) of a moment, and the minute of that day. */
export function companyMoment(now: Date): { day: Date; minute: number } {
  const l = new Date(now.getTime() - 5 * 3600e3);
  return { day: new Date(Date.UTC(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate())), minute: l.getUTCHours() * 60 + l.getUTCMinutes() };
}

/** Is a person's email of the week due at this moment? On THEIR last working day of the week (Monday to Friday, no
 *  Colombian holiday, no approved absence), from the company's «Hora del cierre diario de gestión», company time,
 *  until that day ends. A Friday holiday moves it to Thursday; a person away on Friday gets it on their last day at
 *  work; a person away the whole week gets none. Returns the week (its Monday) and the day. */
export function weekMailDue(now: Date, closeTime: string | null | undefined, away: (d: Date) => boolean = () => false): { week: string; day: string } | null {
  const { day, minute } = companyMoment(now);
  const week = weekStartOf(day);
  const last = lastWorkDay(week, away);
  if (!last || last.getTime() !== day.getTime() || minute < closeMinutes(closeTime)) return null;
  return { week: iso(week), day: iso(day) };
}

/** A send asked for a week that is already over (the worker was down, the job waited): it is not sent late. The
 *  first working day of the next week belongs to the next email, not to this one. */
export function weekMailLate(week: string, now: Date): boolean {
  return companyMoment(now).day.getTime() >= new Date(`${week}T00:00:00Z`).getTime() + 7 * DAY;
}

// ---------- The record of each send ----------

/** SENDING: marked before the email leaves · SENT · UNCERTAIN: the mail service did not say whether it went out ·
 *  FAILED: it clearly did not go out. */
export const SEND_STATES = ["SENDING", "SENT", "UNCERTAIN", "FAILED"] as const;
export type SendState = (typeof SEND_STATES)[number];
export type SendRow = { status: string; attempts: number; updatedAt: Date; /** Gerencia's decision on a send in doubt: RESENT | LEFT */ review?: string | null };

/** How a record reads now. One left «enviando» for a while means the server stopped in the middle: nobody knows
 *  whether the email went out, so it reads as uncertain and is never sent again by itself. */
export function sendState(r: SendRow, now: Date): SendState {
  if (r.status === "SENDING") return now.getTime() - r.updatedAt.getTime() > WEEK_MAIL.stuckMinutes * 60e3 ? "UNCERTAIN" : "SENDING";
  return (SEND_STATES as readonly string[]).includes(r.status) ? (r.status as SendState) : "UNCERTAIN";
}
/** May the worker try a send for this person and week? Never when one went out, may have gone out or is going out
 *  right now; again only after a send that clearly failed, while tries are left — and never once Gerencia decided
 *  to leave it as it is. */
export function mayTrySend(r: SendRow | null): boolean {
  return !r || (r.status === "FAILED" && r.attempts < WEEK_MAIL.tries && r.review !== "LEFT");
}
// ---------- The email as it went out ----------

/** What is kept of an email when it is sent: the week as it was told at that moment, in the language it was told. */
export type FrozenWeekMail = { v: 1; lang: string; insteadOfDay: boolean; input: WeekMailInput };
export const freezeWeekMail = (input: WeekMailInput, lang: string, insteadOfDay: boolean): FrozenWeekMail => ({ v: 1, lang, insteadOfDay, input });
/** Reads what was kept. Anything that is not a week kept by this version reads as nothing: then SOLU says that
 *  email cannot be shown, and never draws half of one. */
export function readFrozenWeekMail(v: unknown): FrozenWeekMail | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>, i = o.input as Record<string, unknown> | null | undefined;
  if (o.v !== 1 || !i || typeof i !== "object") return null;
  const day = (x: unknown) => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x);
  const has = (k: string, kind: "object" | "array") => (kind === "array" ? Array.isArray(i[k]) : !!i[k] && typeof i[k] === "object" && !Array.isArray(i[k]));
  if (!day(i.week) || !day(i.day)) return null;
  if (!["goals", "attention", "commitments", "insights"].every((k) => has(k, "array"))) return null;
  if (!["blocks", "session", "outcomes", "time", "opportunities", "next"].every((k) => has(k, "object"))) return null;
  return { v: 1, lang: o.lang === "EN" ? "EN" : "ES", insteadOfDay: o.insteadOfDay === true, input: i as unknown as WeekMailInput };
}

export const SEND_TEXT: Record<SendState, Txt> = {
  SENDING: { es: "Enviando", en: "Sending" },
  SENT: { es: "Enviado", en: "Sent" },
  UNCERTAIN: { es: "No se sabe si salió", en: "Unknown whether it went out" },
  FAILED: { es: "No salió", en: "Did not go out" },
};

// ---------- What the email is made of ----------

export type MailGoal = {
  text: string; progress: Progress;
  /** what the person confirmed · what SOLU proposes while it is not confirmed */ result: GoalResult | null; proposed: GoalResult | null;
  /** partly met or not met, and not yet passed on: it can go on to next Monday */ canCarry: boolean;
};
export type MailSession = { committed: number | null; real: number; held: boolean; state: SessionState; paused: boolean };
/** A line of «Necesita tu atención»: `in` = days from today to the date it names (negative = it has waited). */
export type MailItem = { key: string; tone: "risk" | "attn" | "info"; lead: string; text: string; href: string | null; in: number | null; /** true = one of the person's own to-dos with a date: it comes after what touches a customer, an order or money */ own?: boolean };
export type MailLine = { lead: string; text: string; href: string | null };
/** A development commitment the person must do, still open. */
export type MailCommitment = { id: string; what: string; due: string; href: string };
export type MonthTarget = { target: number; actual: number };

export type WeekMailInput = {
  /** the Monday of the week · the day the email is told (the person's last working day, or today on screen) */
  week: string; day: string;
  /** the person closed the week */ closed: { at: string } | null;
  blocks: { planned: number; executed: number; moved: number };
  goals: MailGoal[];
  session: MailSession;
  outcomes: Record<OutcomeKey, number>;
  /** the person's own weekly average of the weeks before (at most 8); null = no earlier week */
  avg: Record<OutcomeKey, number> | null; weeksBack: number;
  /** the month's goals of «Mis metas» that count the same thing as a row, with what the month has so far */
  targets: { month: string; rows: Partial<Record<OutcomeKey, MonthTarget>> } | null;
  time: { plannedBy: Record<Family, number>; realBy: Record<Family, number>; plannedTotal: number; realTotal: number; unplanned: number };
  attention: MailItem[];
  commitments: MailCommitment[];
  opportunities: { quiet: MailLine[]; suppliers: MailLine[]; prospects: MailLine[]; totals: { quiet: number; suppliers: number; prospects: number } };
  insights: Insight[];
  next: {
    week: string;
    /** Colombian holidays and the person's approved days off, Monday to Friday of next week */ holidays: string[]; away: string[];
    /** the Monday session of next week: its day, or null when the person has no commitment under way */
    session: { day: string | null; minutes: number; startMin: number } | null;
    /** blocks already planned for next week */ blocks: number;
    visits: { day: string; who: string }[];
    /** dates SOLU has on record for next week (a quote that expires, a promised delivery, a payment) */
    dates: { key: string; day: string; lead: string; text: string; href: string | null }[];
  };
  /** «Lo que recibe tu líder»: only while the team's weekly report is turned on and someone receives this person's.
   *  Who receives it, the day it goes out, and where the person reads the same in SOLU. */
  leaderReport?: { names: string[]; gerencia: boolean; day: string; path: string } | null;
};

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
const num1 = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 1 });
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
/** A figure of the week: money as «$3,150», a count as it is. An average keeps one decimal. */
export const outcomeCell = (k: OutcomeKey, v: number, avg = false) => (OUTCOME[k].money ? usdMoney(v) : avg ? num1(v) : String(Math.round(v)));
/** How an objective stands: what the person confirmed, otherwise what SOLU proposes. */
export const goalState = (g: Pick<MailGoal, "result" | "proposed">): GoalResult | null => g.result ?? g.proposed;

/** The rows of «Lo que produjo tu semana» worth showing: a result with nothing this week, nothing on average and no
 *  goal of the month says nothing, so it is left out. */
export function outcomeRows(i: Pick<WeekMailInput, "outcomes" | "avg" | "targets">): OutcomeKey[] {
  return OUTCOMES.filter((k) => i.outcomes[k] > 0 || (i.avg != null && i.avg[k] > 0) || !!i.targets?.rows[k]);
}

/** «Necesita tu atención»: what puts a result at risk first, then what needs care, then what comes soonest; a
 *  development commitment whose date passed or falls in this week takes its place among them. With the same weight,
 *  what touches a customer, an order or money comes before the person's own to-dos with a date. Up to five. */
export function attentionOf(i: Pick<WeekMailInput, "attention" | "commitments" | "day" | "week">, es: boolean, max: number = WEEK_MAIL.attention): { items: MailItem[]; more: number } {
  const today = new Date(`${i.day}T00:00:00Z`).getTime(), weekEnd = new Date(`${i.week}T00:00:00Z`).getTime() + 6 * DAY;
  const lead = es ? "Compromiso de desarrollo" : "Development commitment";
  const own: MailItem[] = i.commitments.flatMap((c) => {
    const due = new Date(`${c.due}T00:00:00Z`).getTime();
    if (due > weekEnd) return [];
    const n = Math.round((due - today) / DAY);
    const text = n < 0
      ? (es ? `«${c.what}»: su fecha era el ${dayShort(c.due, true)}. Ciérralo con lo que pasó o acuerda una nueva fecha.` : `"${c.what}": its date was ${dayShort(c.due, false)}. Close it with what happened or agree a new date.`)
      : (es ? `«${c.what}» vence el ${dayShort(c.due, true)}.` : `"${c.what}" is due on ${dayShort(c.due, false)}.`);
    return [{ key: `commit:${c.id}`, tone: "attn" as const, lead, text, href: c.href, in: n }];
  });
  const RANK = { risk: 0, attn: 1, info: 2 } as const;
  const all = [...i.attention, ...own].sort((a, b) => RANK[a.tone] - RANK[b.tone] || Number(!!a.own) - Number(!!b.own) || (a.in ?? 1e9) - (b.in ?? 1e9) || a.lead.localeCompare(b.lead) || a.key.localeCompare(b.key));
  return { items: all.slice(0, max), more: Math.max(0, all.length - max) };
}

/** «Fechas importantes» of next week, in order: holidays, days off, the Monday session when it moves, visits, the
 *  dates on record that «Necesita tu atención» did not already name, and development commitments due that week. */
export function nextDates(i: Pick<WeekMailInput, "next" | "commitments" | "attention" | "day" | "week">, es: boolean, max: number = WEEK_MAIL.dates): { day: string; text: string; lead: string | null; href: string | null }[] {
  const n = i.next, start = new Date(`${n.week}T00:00:00Z`).getTime();
  const inNext = (d: string) => { const t = new Date(`${d}T00:00:00Z`).getTime(); return t >= start && t < start + 7 * DAY; };
  const shown = new Set(attentionOf(i, es).items.map((x) => x.key));
  const out: { day: string; text: string; lead: string | null; href: string | null; rank: number }[] = [];
  for (const d of n.holidays) out.push({ day: d, lead: null, href: null, rank: 0, text: es ? "Festivo en Colombia." : "Holiday in Colombia." });
  for (const d of n.away) out.push({ day: d, lead: null, href: null, rank: 0, text: es ? "Tienes una ausencia aprobada." : "You have an approved absence." });
  if (n.session?.day && n.session.day !== n.week) out.push({ day: n.session.day, lead: null, href: "/mi-plan/prospeccion", rank: 1, text: es ? `Tu Lunes de prospección pasa a este día, porque el lunes no es día hábil para ti (${hm(n.session.minutes)}).` : `Your Prospecting Monday moves to this day, because Monday is not a working day for you (${hm(n.session.minutes)}).` });
  for (const v of n.visits) out.push({ day: v.day, lead: v.who, href: "/visitas", rank: 2, text: es ? "Visita planeada." : "Visit planned." });
  for (const x of n.dates) if (!shown.has(x.key)) out.push({ day: x.day, lead: x.lead || null, href: x.href, rank: 2, text: x.text });
  for (const c of i.commitments) if (inNext(c.due)) out.push({ day: c.due, lead: es ? "Compromiso de desarrollo" : "Development commitment", href: c.href, rank: 2, text: es ? `Vence «${c.what}».` : `"${c.what}" is due.` });
  // Days off and holidays are always told; of the rest, the nearest first.
  const fixed = out.filter((x) => x.rank === 0), rest = out.filter((x) => x.rank > 0).sort((a, b) => a.day.localeCompare(b.day) || a.rank - b.rank);
  return [...fixed, ...rest.slice(0, Math.max(0, max - fixed.length))].sort((a, b) => a.day.localeCompare(b.day) || a.rank - b.rank).map(({ rank: _r, ...x }) => x);
}

/** Nothing on record to tell: no block, no time, no result, no objective, no commitment of Monday, nothing to
 *  attend to, no opportunity and nothing coming. That week the person gets no email. */
export function weekMailEmpty(i: WeekMailInput): boolean {
  const o = i.opportunities, n = i.next;
  return i.blocks.planned === 0 && i.blocks.executed === 0 && i.time.realTotal === 0 && i.time.plannedTotal === 0 && OUTCOMES.every((k) => i.outcomes[k] === 0)
    && i.goals.length === 0 && i.session.committed == null && i.attention.length === 0 && i.commitments.length === 0
    && o.quiet.length + o.suppliers.length + o.prospects.length === 0 && n.blocks === 0 && n.visits.length === 0 && n.dates.length === 0 && n.away.length === 0;
}

// ---------- Dates in words ----------

const fmt = (es: boolean, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { timeZone: "UTC", ...o });
const at = (d: string) => new Date(`${d}T00:00:00Z`);
/** "mar 26 ene" / "Tue, Jan 26". */
export function dayShort(d: string, es: boolean): string {
  const p = Object.fromEntries(fmt(es, { weekday: "short", day: "numeric", month: "short" }).formatToParts(at(d)).map((x) => [x.type, x.value.replace(/\.$/, "")]));
  return es ? `${p.weekday} ${p.day} ${p.month}` : `${p.weekday}, ${p.month} ${p.day}`;
}
/** Monday to Friday of a week: "del 18 al 22 de enero" for the subject, "Lunes 18 a viernes 22 de enero de 2027" for the heading. */
export function weekSpan(week: string, es: boolean): { short: string; long: string } {
  const a = at(week), b = new Date(a.getTime() + 4 * DAY);
  const part = (d: Date, o: Intl.DateTimeFormatOptions) => fmt(es, o).format(d);
  const sameMonth = a.getUTCMonth() === b.getUTCMonth();
  const d1 = a.getUTCDate(), d2 = b.getUTCDate(), m1 = part(a, { month: "long" }), m2 = part(b, { month: "long" }), y = b.getUTCFullYear();
  if (es) return {
    short: sameMonth ? `del ${d1} al ${d2} de ${m2}` : `del ${d1} de ${m1} al ${d2} de ${m2}`,
    long: sameMonth ? `Lunes ${d1} a viernes ${d2} de ${m2} de ${y}` : `Lunes ${d1} de ${m1} a viernes ${d2} de ${m2} de ${y}`,
  };
  return {
    short: sameMonth ? `${m2} ${d1}–${d2}` : `${m1} ${d1} – ${m2} ${d2}`,
    long: `Monday, ${m1} ${d1} to Friday, ${m2} ${d2}, ${y}`,
  };
}
const monthName = (period: string, es: boolean) => fmt(es, { month: "long" }).format(at(`${period}-01`));

// ---------- The week in words ----------

/** The week in one sentence, built only from what is on record: results first, then objectives met; with neither,
 *  the blocks closed and the time told; with nothing at all, what the email is. */
export function weekSentence(i: WeekMailInput, name: string, es: boolean): string {
  const o = i.outcomes, parts: string[] = [];
  const add = (a: string, b: string) => parts.push(es ? a : b);
  if (o.won > 0) add(`ganaste ${o.won} ${plural(o.won, "negocio", "negocios")}${o.esagara > 0 ? ` con ${usdMoney(o.esagara)} de Eságara` : ""}`, `you won ${o.won} ${plural(o.won, "deal", "deals")}${o.esagara > 0 ? ` with ${usdMoney(o.esagara)} of Eságara` : ""}`);
  if (o.needs > 0) add(`creaste ${o.needs} ${plural(o.needs, "Necesidad", "Necesidades")}`, `you created ${o.needs} ${plural(o.needs, "Need", "Needs")}`);
  if (o.proposals > 0 && parts.length < 2) add(`enviaste ${o.proposals} ${plural(o.proposals, "propuesta", "propuestas")}`, `you sent ${o.proposals} ${plural(o.proposals, "proposal", "proposals")}`);
  if (o.collected > 0 && parts.length < 2) add(`recaudaste ${usdMoney(o.collected)}`, `you collected ${usdMoney(o.collected)}`);
  if (o.deliveries > 0 && parts.length < 2) add(`hiciste ${o.deliveries} ${plural(o.deliveries, "entrega", "entregas")}`, `you made ${o.deliveries} ${plural(o.deliveries, "delivery", "deliveries")}`);
  if (o.invoiced > 0 && parts.length < 2) add(`facturaste ${usdMoney(o.invoiced)}`, `you invoiced ${usdMoney(o.invoiced)}`);
  const all = i.goals.length, met = i.goals.filter((g) => goalState(g) === "MET").length;
  if (met > 0) add(met === all ? (all === 1 ? "cumpliste tu objetivo de la semana" : `cumpliste tus ${all} objetivos de la semana`) : `cumpliste ${met} de tus ${all} objetivos`, met === all ? (all === 1 ? "you met your objective of the week" : `you met all ${all} of your objectives of the week`) : `you met ${met} of your ${all} objectives`);
  if (!parts.length) {
    if (i.blocks.planned > 0) add(i.blocks.executed === i.blocks.planned ? `cerraste ${i.blocks.planned === 1 ? "el bloque que planeaste" : `los ${i.blocks.planned} bloques que planeaste`}` : `cerraste ${i.blocks.executed} de los ${i.blocks.planned} bloques que planeaste`, i.blocks.executed === i.blocks.planned ? `you closed ${i.blocks.planned === 1 ? "the block you planned" : `all ${i.blocks.planned} blocks you planned`}` : `you closed ${i.blocks.executed} of the ${i.blocks.planned} blocks you planned`);
    if (i.time.realTotal > 0) add(`registraste ${hm(i.time.realTotal)} de trabajo`, `you told ${hm(i.time.realTotal)} of work`);
  }
  if (!parts.length) return es ? `${name}, esto es lo que SOLU tiene registrado de tu semana y lo que viene.` : `${name}, this is what SOLU has on record for your week and what is coming.`;
  const list = new Intl.ListFormat(es ? "es" : "en", { style: "long", type: "conjunction" }).format(parts);
  return es ? `${name}, esta semana ${list}.` : `${name}, this week ${list}.`;
}

export type Told = { fact: string; /** the question the closing asks about it */ ask?: string };
export type Step = { fact: string; step: string; link: { label: string; path: string } | null };

/** «Lo que hiciste bien»: one thing, with its evidence. A result clearly above the person's own average or the
 *  channel that works best (the rules of «Cierre de la semana»); otherwise the objectives met, the session held for
 *  the time committed, or every planned block closed. Null = nothing clear enough to say; then nothing is said. */
export function didWell(i: WeekMailInput, es: boolean): Told | null {
  const good = i.insights.find((x) => x.kind === "good");
  if (good) {
    const k = good.key.startsWith("above-") ? (good.key.slice(6) as OutcomeKey) : null;
    // The same rule, told with this email's figures («$3,150», not «USD 3.150»).
    if (k && i.avg && OUTCOME[k]) return { fact: es ? `${OUTCOME[k].name.es}: ${outcomeCell(k, i.outcomes[k])} esta semana; tu promedio es ${outcomeCell(k, i.avg[k], true)} por semana.` : `${OUTCOME[k].name.en}: ${outcomeCell(k, i.outcomes[k])} this week; your average is ${outcomeCell(k, i.avg[k], true)} a week.`, ask: es ? good.ask.es : good.ask.en };
    return { fact: es ? good.fact.es : good.fact.en, ask: es ? good.ask.es : good.ask.en };
  }
  const all = i.goals.length, met = i.goals.filter((g) => goalState(g) === "MET").length;
  if (all > 0 && met === all) return { fact: es ? (all === 1 ? "Cumpliste el objetivo que te pusiste para la semana." : `Cumpliste los ${all} objetivos que te pusiste para la semana.`) : all === 1 ? "You met the objective you set for the week." : `You met all ${all} objectives you set for the week.` };
  const s = i.session;
  if (s.committed != null && s.real >= s.committed && s.real > 0) return { fact: es ? `Tu sesión del lunes tuvo ${hm(s.real)} de tiempo real; te habías comprometido a ${hm(s.committed)}.` : `Your Monday session took ${hm(s.real)} of real time; you had committed ${hm(s.committed)}.` };
  if (i.blocks.planned >= 3 && i.blocks.executed === i.blocks.planned) return { fact: es ? `Cerraste los ${i.blocks.planned} bloques que planeaste para la semana.` : `You closed all ${i.blocks.planned} blocks you planned for the week.` };
  if (met > 0) return { fact: es ? `Cumpliste ${met} de los ${all} objetivos que te pusiste para la semana.` : `You met ${met} of the ${all} objectives you set for the week.` };
  return null;
}

/** «Una mejora»: one fact of the person's own record and ONE concrete step for next week. The first thing worth a
 *  look by the rules of «Cierre de la semana»; otherwise the Monday session with no real time or with clearly less
 *  than the time committed, a week with no real time told, less than half of the planned blocks closed, or no
 *  objectives. Null = nothing to propose. */
export function oneImprovement(i: WeekMailInput, es: boolean): Step | null {
  const t = (a: string, b: string) => (es ? a : b);
  const cierre = `/mi-plan/cierre?w=${i.week}#h-mejora`, plan = `/mi-plan?w=${i.next.week}`;
  const look = i.insights.find((x) => x.kind === "look");
  if (look) {
    const fact = es ? look.fact.es : look.fact.en;
    if (look.act?.kind === "protect") {
      const fam = es ? FAMILY[look.act.family].name.es.toLowerCase() : FAMILY[look.act.family].name.en.toLowerCase();
      return { fact, step: t(`protege dos bloques para ${fam} en tu próxima semana.`, `protect two blocks for ${fam} in your next week.`), link: { label: t("Proteger 2 bloques", "Protect 2 blocks"), path: cierre } };
    }
    if (look.act?.kind === "reserve") return { fact, step: t("revisa tu reserva para urgencias en Mi perfil, o anota qué urgencia se repitió para prevenirla.", "review your reserve for urgencies in My profile, or note which urgency kept coming back so it can be prevented."), link: { label: t("Revisar mi reserva en Mi perfil", "Review my reserve in My profile"), path: "/profile#jornada" } };
    if (look.key.startsWith("over-")) return { fact, step: t("al planear la próxima semana, dale a esa familia el tiempo que realmente tomó.", "when you plan next week, give that family the time it really took."), link: { label: t("Planear la próxima semana", "Plan next week"), path: plan } };
    if (look.key === "moved") return { fact, step: t("planea la próxima semana con menos bloques por día, dejando libre tu reserva para urgencias.", "plan next week with fewer blocks a day, leaving your reserve for urgencies free."), link: { label: t("Planear la próxima semana", "Plan next week"), path: plan } };
    return { fact, step: t("al planear la próxima semana, dales a esos bloques el tiempo que realmente toman.", "when you plan next week, give those blocks the time they really take."), link: { label: t("Planear la próxima semana", "Plan next week"), path: plan } };
  }
  const s = i.session;
  if (s.committed != null && !s.held && s.state !== "off") return {
    fact: t(`Te comprometiste a ${hm(s.committed)} para tu Lunes de prospección y la sesión no tiene tiempo real anotado.`, `You committed ${hm(s.committed)} to your Prospecting Monday and the session has no real time noted.`),
    step: t("el lunes, empieza la sesión desde Hoy: el bloque ya está en tu agenda.", "on Monday, start the session from Today: the block is already in your plan."),
    link: { label: t("Abrir Lunes de prospección", "Open Prospecting Monday"), path: "/mi-plan/prospeccion" },
  };
  if (s.committed != null && s.real > 0 && s.real < s.committed * WEEK_MAIL.shortSession) return {
    fact: t(`Te comprometiste a ${hm(s.committed)} para tu Lunes de prospección y la sesión tuvo ${hm(s.real)} de tiempo real.`, `You committed ${hm(s.committed)} to your Prospecting Monday and the session took ${hm(s.real)} of real time.`),
    step: t("el lunes, deja ese bloque sin otra cita encima; si ese tiempo no cabe en tu lunes, cambia el compromiso por uno que sí puedas cumplir.", "on Monday, keep that block free of other appointments; if that time does not fit in your Monday, change the commitment to one you can keep."),
    link: { label: t("Abrir Lunes de prospección", "Open Prospecting Monday"), path: "/mi-plan/prospeccion" },
  };
  if (i.blocks.planned > 0 && i.time.realTotal === 0) return {
    fact: t(`Planeaste ${i.blocks.planned} ${plural(i.blocks.planned, "bloque", "bloques")} y no hay tiempo real anotado esta semana.`, `You planned ${i.blocks.planned} ${plural(i.blocks.planned, "block", "blocks")} and there is no real time noted this week.`),
    step: t("al cerrar cada bloque, anota cuánto tomó: con eso SOLU puede compararte con tu propio promedio.", "when you close each block, note how long it took: with that SOLU can compare you with your own average."),
    link: { label: t("Abrir Hoy", "Open Today"), path: "/mi-dia" },
  };
  if (i.blocks.planned >= 2 && i.blocks.executed * 2 < i.blocks.planned) return {
    fact: t(`Cerraste ${i.blocks.executed} de los ${i.blocks.planned} bloques que planeaste para la semana.`, `You closed ${i.blocks.executed} of the ${i.blocks.planned} blocks you planned for the week.`),
    step: t("al terminar cada bloque, ciérralo en Hoy con lo que pasó; al que no alcances, ponle una fecha nueva ese mismo día.", "when you finish each block, close it in Today with what happened; give a new date, that same day, to the one you do not reach."),
    link: { label: t("Abrir Hoy", "Open Today"), path: "/mi-dia" },
  };
  if (i.goals.length === 0) return {
    fact: t("Esta semana no tuviste objetivos de la semana.", "This week you had no objectives of the week."),
    step: t("el lunes, elige uno o dos en tu Lunes de prospección; tú decides cuáles y cuántos.", "on Monday, choose one or two in your Prospecting Monday; you decide which and how many."),
    link: { label: t("Abrir Lunes de prospección", "Open Prospecting Monday"), path: "/mi-plan/prospeccion" },
  };
  return null;
}

// ---------- How it reads ----------

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const C = { paper: "#f6f8fb", surface: "#ffffff", sunken: "#eef2f7", line: "#dde3ec", lineS: "#c3ccd9", ink: "#0f1b2d", ink2: "#46546a", ink3: "#637089", brand: "#0f4c75", ok: "#1e7a4c", okSoft: "#e6f4ec", attn: "#a34a07", attnSoft: "#fdf0e1", risk: "#b42318", riskSoft: "#fbeceb" } as const;
const FONT = "font-family:'Segoe UI',Arial,Helvetica,sans-serif";
const SMALL = `font-size:13px;line-height:18px;color:${C.ink2}`;
const CAPTION = `font-size:12px;line-height:16px;color:${C.ink3}`;
const LABEL = `font-size:12px;line-height:16px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:${C.ink3}`;
type Chip = "ok" | "attn" | "risk" | "plain";
const CHIP: Record<Exclude<Chip, "plain">, [string, string]> = { ok: [C.ok, C.okSoft], attn: [C.attn, C.attnSoft], risk: [C.risk, C.riskSoft] };

export type WeekMailOut = { subject: string; preheader: string; text: string; html: string };

/** The email of one person's week, as text and as HTML. `url`: SOLU's address, null when the server does not know it
 *  (then names are plain text and there is no button). `from`: the mailbox it goes out from, told in the foot.
 *  `insteadOfDay`: the evening email does not go out to this person today because this one does. */
export function weekMail(i: WeekMailInput, person: { name: string; lang: string }, o: { url: string | null; from?: string | null; insteadOfDay?: boolean }): WeekMailOut {
  const es = person.lang !== "EN";
  const t = (a: string, b: string) => (es ? a : b);
  const link = (path: string | null | undefined) => (o.url && path ? `${o.url}${path}` : null);
  const a = (path: string | null | undefined, label: string, style = `color:${C.brand}`) => { const h = link(path); return h ? `<a href="${esc(h)}" style="${style}">${esc(label)}</a>` : esc(label); };
  const first = person.name.trim().split(/\s+/)[0] || person.name;
  const span = weekSpan(i.week, es), nextSpan = weekSpan(i.next.week, es);

  const text: string[] = [], html: string[] = [];
  /** One full-width row of the letter. */
  const row = (inner: string, pad = "0 24px 8px") => html.push(`<tr><td style="padding:${pad};${FONT};font-size:14px;line-height:20px;color:${C.ink}">${inner}</td></tr>`);
  const head = (s: string, note?: string) => {
    text.push("", s.toUpperCase(), ...(note ? [note] : []));
    row(`<div style="border-top:1px solid ${C.line};padding-top:20px;${LABEL}">${esc(s)}</div>${note ? `<div style="${SMALL};padding-top:4px">${esc(note)}</div>` : ""}`, "20px 24px 10px");
  };
  const sub = (s: string) => { text.push("", `${s}:`); row(`<div style="${LABEL}">${esc(s)}</div>`, "8px 24px 6px"); };
  const para = (plain: string, rich = esc(plain), style = "") => { text.push(plain); row(`<div style="${style}">${rich}</div>`); };
  const small = (plain: string, rich = esc(plain)) => para(plain, rich, SMALL);
  const caption = (plain: string, rich = esc(plain)) => para(plain, rich, CAPTION);
  const chip = (k: Chip, s: string) => k === "plain"
    ? `<span style="display:inline-block;padding:1px 7px;border:1px dashed ${C.lineS};color:${C.ink2};font-size:12px;line-height:16px;font-weight:700;white-space:nowrap">${esc(s)}</span>`
    : `<span style="display:inline-block;padding:2px 8px;background:${CHIP[k][1]};color:${CHIP[k][0]};font-size:12px;line-height:16px;font-weight:700;white-space:nowrap">${esc(s)}</span>`;
  const buttons = (list: { path: string; label: string; main: boolean }[]) => {
    const live = list.filter((b) => link(b.path));
    if (!live.length) return;
    for (const b of live) text.push(`${b.label}: ${link(b.path)}`);
    const cell = (b: (typeof live)[number]) => b.main
      ? `<td bgcolor="${C.brand}" style="background:${C.brand};border-radius:4px"><a href="${esc(link(b.path)!)}" style="display:inline-block;padding:12px 20px;${FONT};font-size:14px;line-height:20px;font-weight:700;color:#ffffff;text-decoration:none">${esc(b.label)}</a></td>`
      : `<td style="border:1px solid ${C.lineS};border-radius:4px"><a href="${esc(link(b.path)!)}" style="display:inline-block;padding:11px 19px;${FONT};font-size:14px;line-height:20px;font-weight:700;color:${C.brand};text-decoration:none">${esc(b.label)}</a></td>`;
    // One button per line: side by side they do not fit a phone, and Outlook does not wrap them.
    row(live.map((b) => `<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:separate;margin:0 0 8px"><tr>${cell(b)}</tr></table>`).join(""), "8px 24px 0");
  };
  const moreLine = (rest: number, path: string, label: string) => { if (rest <= 0) return; const s = t(`y ${rest} más`, `and ${rest} more`); text.push(`  ${s}${link(path) ? `: ${link(path)}` : ""}`); row(`<div style="${SMALL}">${esc(s)}${link(path) ? `: ${a(path, label)}` : ""}</div>`); };
  /** A table of figures: the first column names the row, the others are figures on the right. */
  const table = (heads: { label: string; width: number }[], rows: { name: string; strong?: boolean; cells: { v: string; under?: string; tone?: "up" | "down" }[] }[]) => {
    const th = (h: { label: string; width: number }, k: number) => `<th scope="col" align="${k ? "right" : "left"}" width="${h.width}%" style="width:${h.width}%;padding:0 0 8px ${k ? 8 : 0}px;border-bottom:1px solid ${C.lineS};${FONT};${LABEL};text-align:${k ? "right" : "left"}">${esc(h.label)}</th>`;
    const td = (c: { v: string; under?: string; tone?: "up" | "down" }) => `<td align="right" valign="top" style="padding:8px 0 8px 8px;border-bottom:1px solid ${C.line};${FONT};font-size:14px;line-height:20px;color:${C.ink};text-align:right;white-space:nowrap">${esc(c.v)}${c.under ? `<br><span style="font-size:12px;line-height:16px;font-weight:${c.tone ? 700 : 400};color:${c.tone === "up" ? C.ok : c.tone === "down" ? C.attn : C.ink3}">${esc(c.under)}</span>` : ""}</td>`;
    row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${heads.map(th).join("")}</tr>${rows.map((r) => `<tr><th scope="row" align="left" valign="top" style="padding:8px 0;border-bottom:1px solid ${C.line};${FONT};font-size:14px;line-height:20px;font-weight:${r.strong ? 700 : 400};color:${C.ink};text-align:left">${esc(r.name)}</th>${r.cells.map(td).join("")}</tr>`).join("")}</table>`);
  };

  // ---------- The week in one sentence, and the button ----------
  const lead = weekSentence(i, first, es);
  text.push(lead);
  row(`<div style="font-size:16px;line-height:24px">${esc(lead)}</div>`, "24px 24px 8px");
  const cierre = `/mi-plan/cierre?w=${i.week}`;
  if (i.closed) {
    const when = new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { weekday: "long", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Bogota" }).format(new Date(i.closed.at));
    buttons([{ path: cierre, label: t("Abrir el cierre de mi semana", "Open the closing of my week"), main: true }]);
    small(t(`Cerraste tu semana el ${when}. Las cifras de tus objetivos y de tu sesión del lunes son las de ese momento.`, `You closed your week on ${when}. The figures of your objectives and of your Monday session are the ones of that moment.`));
  } else {
    buttons([{ path: `${cierre}#h-cerrar`, label: t("Cerrar mi semana", "Close my week"), main: true }, { path: `/mi-plan?w=${i.week}`, label: t("Abrir mi semana en SOLU", "Open my week in SOLU"), main: false }]);
    small(t("Tu semana todavía no está cerrada. Al cerrarla quedan guardadas las cifras de ese momento.", "Your week is not closed yet. Closing it keeps the figures of that moment."));
  }
  if (o.insteadOfDay) small(
    t("Hoy este correo reemplaza al correo de la tarde. El cierre de tu día está en «Mi cierre de hoy».", "Today this email replaces the evening email. The closing of your day is in “My closing today”."),
    `${esc(t("Hoy este correo reemplaza al correo de la tarde. El cierre de tu día está en", "Today this email replaces the evening email. The closing of your day is in"))} ${a("/mi-dia#cierre", t("«Mi cierre de hoy»", "“My closing today”"))}.`,
  );

  // ---------- My objectives ----------
  if (i.goals.length) {
    head(t("Tus objetivos", "Your objectives"), tallyText(i.goals.map((g) => g.result), es));
    for (const g of i.goals) {
      const state = g.result ? chip(g.result === "MET" ? "ok" : "plain", es ? RESULT[g.result].name.es : RESULT[g.result].name.en) : chip("plain", es ? UNCONFIRMED.es : UNCONFIRMED.en);
      const word = g.result ? (es ? RESULT[g.result].name.es : RESULT[g.result].name.en) : es ? UNCONFIRMED.es : UNCONFIRMED.en;
      const prop = !g.result && g.proposed ? t(`SOLU propone «${RESULT[g.proposed].name.es}»: confírmalo al cerrar la semana.`, `SOLU proposes “${RESULT[g.proposed].name.en}”: confirm it when you close the week.`) : !g.result && (g.progress.counted || g.progress.total > 0) ? t("La semana sigue: lo confirmas al cerrarla.", "The week is still going: you confirm it when you close it.") : !g.result ? t("Confírmalo al cerrar la semana: solo tú sabes cómo quedó.", "Confirm it when you close the week: only you know how it ended.") : "";
      const line = [reviewProgressText(g.progress, es), prop].filter(Boolean).join(" · ");
      const w = Math.max(0, Math.min(100, pct(g.progress.total, g.progress.target)));
      text.push(`- [${word}] ${g.text}`, `    ${line}`);
      row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr><td valign="top" style="${FONT};font-size:14px;line-height:20px;font-weight:700;color:${C.ink}">${esc(g.text)}</td><td valign="top" align="right" style="padding-left:12px;white-space:nowrap">${state}</td></tr></table>`
        + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:6px 0"><tr>${w > 0 ? `<td width="${w}%" style="width:${w}%;height:8px;background:${C.brand};font-size:0;line-height:0">&nbsp;</td>` : ""}${w < 100 ? `<td width="${100 - w}%" style="width:${100 - w}%;height:8px;background:${C.sunken};font-size:0;line-height:0">&nbsp;</td>` : ""}</tr></table>`
        + `<div style="${SMALL}">${esc(line)}</div>`, "0 24px 14px");
    }
  }

  // ---------- My Monday session ----------
  const s = i.session;
  if (s.committed != null || s.real > 0 || s.held) {
    head(t("Tu sesión del lunes", "Your Monday session"));
    if (s.committed != null) {
      const real = s.real > 0 ? hm(s.real) : s.held ? t("Sin tiempo anotado", "No time noted") : "—";
      text.push(t(`Tiempo real: ${real} · Comprometido: ${hm(s.committed)}`, `Real time: ${real} · Committed: ${hm(s.committed)}`));
      const cell = (v: string, l: string) => `<td valign="top" style="padding:0 28px 0 0;${FONT}"><div style="font-size:24px;line-height:28px;font-weight:700;color:${C.ink};white-space:nowrap">${esc(v)}</div><div style="${SMALL}">${esc(l)}</div></td>`;
      row(`<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${cell(real, t("de tiempo real", "of real time"))}${cell(hm(s.committed), t("comprometido", "committed"))}</tr></table>`);
    }
    small(reviewTime({ ...s, isCurrent: true }, es));
  }

  // ---------- What my week produced ----------
  const keys = outcomeRows(i);
  if (keys.length) {
    const hasAvg = i.avg != null, tg = i.targets && keys.some((k) => i.targets!.rows[k]) ? i.targets : null;
    const month = tg ? monthName(tg.month, es) : "";
    const note = hasAvg
      ? t(`Cada resultado frente a tu propio promedio de ${i.weeksBack === 1 ? "la última semana" : `las últimas ${i.weeksBack} semanas`}${tg ? ` y a tu meta de ${month}` : ""}.`, `Each result against your own average of the last ${i.weeksBack === 1 ? "week" : `${i.weeksBack} weeks`}${tg ? ` and your goal for ${month}` : ""}.`)
      : t(`Todavía no hay semanas anteriores para comparar: tu promedio aparece desde tu segunda semana en SOLU${tg ? `. Las metas son las de ${month}` : ""}.`, `There are no earlier weeks to compare with yet: your average shows from your second week in SOLU${tg ? `. The goals are those of ${month}` : ""}.`);
    head(t("Lo que produjo tu semana", "What your week produced"), note);
    const up = t("arriba", "above"), down = t("abajo", "below");
    const heads = [{ label: t("Resultado", "Result"), width: tg && hasAvg ? 30 : tg || hasAvg ? 40 : 60 }, { label: t("Esta semana", "This week"), width: tg && hasAvg ? 21 : tg || hasAvg ? 28 : 40 }, ...(hasAvg ? [{ label: t("Tu promedio", "Your average"), width: tg ? 21 : 32 }] : []), ...(tg ? [{ label: t(`Meta de ${month}`, `Goal for ${month}`), width: hasAvg ? 28 : 32 }] : [])];
    const rows = keys.map((k) => {
      const v = versusAvg(i.outcomes[k], i.avg ? i.avg[k] : null), m = tg?.rows[k];
      const tone = v === "up" ? ("up" as const) : v === "down" ? ("down" as const) : undefined;
      const name = es ? OUTCOME[k].name.es : OUTCOME[k].name.en;
      text.push(`- ${name}: ${outcomeCell(k, i.outcomes[k])}${tone ? ` (${tone === "up" ? up : down})` : ""}${i.avg ? t(` · tu promedio ${outcomeCell(k, i.avg[k], true)}`, ` · your average ${outcomeCell(k, i.avg[k], true)}`) : ""}${m ? t(` · meta de ${month} ${outcomeCell(k, m.target)}, llevas ${outcomeCell(k, m.actual)}`, ` · goal for ${month} ${outcomeCell(k, m.target)}, ${outcomeCell(k, m.actual)} so far`) : ""}`);
      return { name, cells: [{ v: outcomeCell(k, i.outcomes[k]), under: tone ? (tone === "up" ? up : down) : undefined, tone }, ...(hasAvg ? [{ v: outcomeCell(k, i.avg![k], true) }] : []), ...(tg ? [m ? { v: outcomeCell(k, m.target), under: t(`llevas ${outcomeCell(k, m.actual)}`, `${outcomeCell(k, m.actual)} so far`) } : { v: "—" }] : [])] };
    });
    table(heads, rows);
    const notes = [
      ...(hasAvg ? [t("«Arriba» y «abajo» aparecen solo cuando la diferencia con tu promedio es clara.", "“Above” and “below” show only when the difference with your average is clear.")] : []),
      ...(tg ? [t("Las metas son del mes, las de «Mis metas»: SOLU no tiene metas por semana.", "The goals are monthly, the ones in “My goals”: SOLU has no weekly goals.")] : []),
    ];
    if (notes.length) caption(notes.join(" "), `${esc(notes.join(" "))}${tg && link("/comercial/metas") ? ` ${a("/comercial/metas", t("Abrir Mis metas", "Open My goals"))}` : ""}`);
  }

  // ---------- My time by family ----------
  const fam = familyRows(i.time.plannedBy, i.time.realBy);
  if (fam.length) {
    head(t("Tu tiempo por familia", "Your time by family"));
    const dur = (m: number) => (m > 0 ? hm(m) : "—");
    for (const r of fam) text.push(`- ${es ? FAMILY[r.k].name.es : FAMILY[r.k].name.en}: ${t("planeado", "planned")} ${dur(r.plan)} · ${t("real", "real")} ${dur(r.real)}`);
    text.push(`- ${t("Total", "Total")}: ${t("planeado", "planned")} ${dur(i.time.plannedTotal)} · ${t("real", "real")} ${dur(i.time.realTotal)}`);
    table([{ label: t("Familia", "Family"), width: 44 }, { label: t("Planeado", "Planned"), width: 26 }, { label: t("Real", "Real"), width: 30 }], [
      ...fam.map((r) => ({ name: es ? FAMILY[r.k].name.es : FAMILY[r.k].name.en, cells: [{ v: dur(r.plan) }, { v: dur(r.real) }] })),
      { name: t("Total", "Total"), strong: true, cells: [{ v: dur(i.time.plannedTotal) }, { v: dur(i.time.realTotal) }] },
    ]);
    if (i.time.unplanned > 0 && i.time.realTotal > 0) caption(t(`Trabajo no planeado: ${hm(i.time.unplanned)}, el ${pct(i.time.unplanned, i.time.realTotal)} % de tu tiempo real.`, `Work that was not planned: ${hm(i.time.unplanned)}, ${pct(i.time.unplanned, i.time.realTotal)} % of your real time.`));
  }

  // ---------- Needs my attention ----------
  const att = attentionOf(i, es);
  if (att.items.length) {
    head(t("Necesita tu atención", "Needs your attention"), t("Lo de mayor impacto primero.", "What has the most impact first."));
    for (const x of att.items) {
      const word = x.tone === "risk" ? t("Riesgo", "Risk") : x.tone === "attn" ? t("Atención", "Attention") : t("Viene", "Coming");
      const when = x.in != null && !x.key.startsWith("commit:") ? ` (${whenText(x.in, es)})` : "";
      text.push(`- [${word}] ${x.lead ? `${x.lead}. ` : ""}${x.text}${when}`, ...(link(x.href) ? [`    ${link(x.href)}`] : []));
      row(`<div>${chip(x.tone === "risk" ? "risk" : x.tone === "attn" ? "attn" : "plain", word)}${x.lead ? ` <b>${a(x.href, x.lead)}</b>` : ""}</div><div style="padding-top:4px">${esc(x.text)}${when ? `<span style="color:${C.ink2}">${esc(when)}</span>` : ""}</div>`, "0 24px 14px");
    }
    moreLine(att.more, "/mi-dia/panorama", t("Abrir Mi panorama", "Open My outlook"));
  }

  // ---------- Opportunities ----------
  const op = i.opportunities;
  const lists: [string, MailLine[], number][] = [
    [es ? LIST.quiet.name.es : LIST.quiet.name.en, op.quiet, op.totals.quiet],
    [es ? LIST.suppliers.name.es : LIST.suppliers.name.en, op.suppliers, op.totals.suppliers],
    [es ? LIST.prospects.name.es : LIST.prospects.name.en, op.prospects, op.totals.prospects],
  ];
  if (lists.some(([, l]) => l.length)) {
    head(t("Oportunidades", "Opportunities"));
    for (const [name, list, total] of lists) {
      if (!list.length) continue;
      sub(name);
      const shown = list.slice(0, WEEK_MAIL.perList);
      for (const l of shown) { text.push(`- ${l.lead}: ${l.text}`, ...(link(l.href) ? [`    ${link(l.href)}`] : [])); row(`<div><b>${a(l.href, l.lead)}</b><span style="color:${C.ink2}"> · ${esc(l.text)}</span></div>`, "0 24px 6px"); }
      moreLine(Math.max(total, list.length) - shown.length, "/mi-plan/prospeccion", t("Abrir Lunes de prospección", "Open Prospecting Monday"));
    }
    const all = t("Abrir las listas en Lunes de prospección", "Open the lists in Prospecting Monday");
    if (link("/mi-plan/prospeccion")) { text.push(`${all}: ${link("/mi-plan/prospeccion")}`); row(`<div>${a("/mi-plan/prospeccion", all)}</div>`, "6px 24px 8px"); }
  }

  // ---------- What I did well, and one improvement ----------
  const well = didWell(i, es), better = oneImprovement(i, es);
  if (well || better) {
    head(well && better ? t("Lo que hiciste bien, y una mejora", "What you did well, and one improvement") : well ? t("Lo que hiciste bien", "What you did well") : t("Una mejora para la próxima semana", "One improvement for next week"));
    if (well) {
      text.push(`[${t("Bien", "Well done")}] ${well.fact}${well.ask ? ` ${well.ask}` : ""}`);
      row(`<div>${chip("ok", t("Bien", "Well done"))}</div><div style="padding-top:4px">${esc(well.fact)}${well.ask ? ` ${esc(well.ask)}` : ""}</div>`, "0 24px 14px");
    }
    if (better) {
      const stepLabel = t("Un paso para la próxima semana:", "One step for next week:");
      text.push(`[${t("Una mejora", "One improvement")}] ${better.fact}`, `${stepLabel} ${better.step}`, ...(better.link && link(better.link.path) ? [`    ${better.link.label}: ${link(better.link.path)}`] : []));
      row(`<div>${chip("attn", t("Una mejora", "One improvement"))}</div><div style="padding-top:4px">${esc(better.fact)}</div><div style="padding-top:4px"><b>${esc(stepLabel)}</b> ${esc(better.step)}${better.link && link(better.link.path) ? ` ${a(better.link.path, better.link.label)}` : ""}</div>`, "0 24px 10px");
    }
    caption(t("Sale de reglas fijas de SOLU sobre tu propio registro, sin IA. Tú decides.", "It comes from SOLU's fixed rules over your own record, with no AI. You decide."));
  }

  // ---------- Next week ----------
  const dates = nextDates(i, es), carry = i.goals.filter((g) => g.canCarry);
  {
    const n = i.next;
    head(t("La próxima semana", "Next week"), `${nextSpan.long}.`);
    const planned = n.blocks > 0
      ? t(`Ya tienes ${n.blocks} ${plural(n.blocks, "bloque planeado", "bloques planeados")} para esa semana.`, `You already have ${n.blocks} ${plural(n.blocks, "block", "blocks")} planned for that week.`)
      : t("Todavía no tienes bloques planeados para esa semana.", "You have no blocks planned for that week yet.");
    const planLabel = t("Planear la próxima semana", "Plan next week"), planPath = `/mi-plan?w=${n.week}`;
    text.push(planned, ...(link(planPath) ? [`${planLabel}: ${link(planPath)}`] : []));
    row(`<div>${esc(planned)}${link(planPath) ? ` ${a(planPath, planLabel)}` : ""}</div>`);
    if (n.session?.day && n.session.day === n.week) para(t(`Tu Lunes de prospección: ${dayShort(n.session.day, true)}, ${hm(n.session.minutes)}.`, `Your Prospecting Monday: ${dayShort(n.session.day, false)}, ${hm(n.session.minutes)}.`));
    if (dates.length) {
      sub(t("Fechas importantes", "Important dates"));
      for (const d of dates) {
        text.push(`- ${dayShort(d.day, es)} · ${d.lead ? `${d.lead}. ` : ""}${d.text}`, ...(link(d.href) ? [`    ${link(d.href)}`] : []));
        row(`<div><span style="white-space:nowrap;color:${C.ink2}">${esc(dayShort(d.day, es))}</span> · ${d.lead ? `<b>${a(d.href, d.lead)}</b>. ` : ""}${esc(d.text)}${!d.lead && link(d.href) ? ` ${a(d.href, t("Abrir", "Open"))}` : ""}</div>`, "0 24px 6px");
      }
    }
    if (carry.length) {
      sub(t("Objetivos sin terminar que pueden pasar al lunes", "Unfinished objectives that can move to Monday"));
      for (const g of carry) {
        const left = Math.max(1, g.progress.target - g.progress.total);
        const say = t(`«${g.text}»: ${left === 1 ? "falta 1" : `faltan ${left}`}.`, `"${g.text}": ${left} left.`);
        text.push(`- ${say}`);
        row(`<div>${esc(say)}</div>`, "0 24px 6px");
      }
      const pass = t("Pasar al lunes siguiente", "Pass to next Monday"), passPath = `${cierre}#lunes`;
      const how = t("Se pasan uno por uno en «Cierre de la semana»; el objetivo nuevo pide solo lo que faltó.", "They are passed one by one in “Closing of the week”; the new objective asks only for what was left.");
      text.push(how, ...(link(passPath) ? [`${pass}: ${link(passPath)}`] : []));
      row(`<div style="${SMALL}">${esc(how)}${link(passPath) ? ` ${a(passPath, pass)}` : ""}</div>`);
    }
  }

  // ---------- What my leader receives ----------
  const lr = i.leaderReport;
  if (lr && (lr.names.length || lr.gerencia)) {
    const who = new Intl.ListFormat(es ? "es" : "en", { style: "long", type: "conjunction" }).format([...lr.names, ...(lr.gerencia ? [t("Gerencia", "Management")] : [])]);
    const many = lr.names.length + (lr.gerencia ? 1 : 0) > 1;
    head(t("Lo que recibe tu líder", "What your leader receives"));
    para(t(`El ${dayShort(lr.day, true)}, ${who} ${many ? "reciben" : "recibe"} el informe semanal del equipo, que incluye tu semana.`, `On ${dayShort(lr.day, false)}, ${who} ${many ? "receive" : "receives"} the team's weekly report, which includes your week.`));
    small(t("De ti incluye: tus objetivos y cómo quedaron, el tiempo comprometido y real de tu sesión del lunes, tus resultados frente a tu propio promedio y tu meta, lo que está en riesgo, cómo planeaste tu tiempo por familia, y lo que las reglas de SOLU te señalaron en tu cierre, con sugerencias y preguntas para conversar contigo.", "About you it includes: your objectives and how they ended, the committed and real time of your Monday session, your results against your own average and goal, what is at risk, how you planned your time by family, and what SOLU's rules pointed out in your closing, with suggestions and questions for a conversation with you."));
    const not = t("No incluye tu agenda, tus bloques, ni lo que escribes en «¿Qué pasó?» o al cerrar tu día y tu semana.", "It does not include your agenda, your blocks, or what you write under “What happened?” or when closing your day and your week.");
    const see = t("Ver lo que reciben de mí", "See what they receive about me");
    text.push(not, ...(link(lr.path) ? [`${see}: ${link(lr.path)}`] : []));
    row(`<div style="${SMALL}">${esc(not)}${link(lr.path) ? ` ${a(lr.path, see)}` : ""}</div>`);
  }

  // ---------- The foot ----------
  const foot = [
    t("Todo sale de lo registrado en SOLU; lo que no está registrado no aparece. Si algo ya cambió, actualízalo en SOLU.", "Everything comes from what is recorded in SOLU; what is not recorded does not show. If something already changed, update it in SOLU."),
    t(`Este correo es interno y solo lo recibes tú${o.from ? `; sale desde ${o.from}` : ""}.`, `This email is internal and only you receive it${o.from ? `; it goes out from ${o.from}` : ""}.`),
  ];
  const stop = t(`Para verlo en pantalla o dejar de recibirlo, escribe «${WEEK_MAIL_NAME.es}» en la barra de búsqueda de SOLU; tu semana sigue disponible allí.`, `To see it on screen or stop receiving it, type “${WEEK_MAIL_NAME.en}” in SOLU's search bar; your week stays available there.`);
  const open = t(`Abrir ${WEEK_MAIL_NAME.es}`, `Open ${WEEK_MAIL_NAME.en}`);
  text.push("", ...foot, stop, ...(link(WEEK_MAIL_PATH) ? [link(WEEK_MAIL_PATH)!] : []));
  html.push(`<tr><td style="padding:22px 24px 24px;${FONT};${CAPTION}"><div style="border-top:1px solid ${C.line};padding-top:14px">${foot.map(esc).join("<br>")}<br>${esc(stop)}${link(WEEK_MAIL_PATH) ? ` ${a(WEEK_MAIL_PATH, open)}` : ""}</div></td></tr>`);

  const all = i.goals.length, met = i.goals.filter((g) => goalState(g) === "MET").length;
  const subject = [
    t(`SOLU: tu semana ${span.short}`, `SOLU: your week, ${span.short}`),
    ...(met > 0 ? [met === all ? t(`${all} ${plural(all, "objetivo cumplido", "objetivos cumplidos")}`, `${all} ${plural(all, "objective", "objectives")} met`) : t(`${met} de ${all} objetivos cumplidos`, `${met} of ${all} objectives met`)] : []),
    ...(i.outcomes.won > 0 ? [t(`${i.outcomes.won} ${plural(i.outcomes.won, "negocio ganado", "negocios ganados")}`, `${i.outcomes.won} ${plural(i.outcomes.won, "deal", "deals")} won`)] : i.outcomes.needs > 0 ? [t(`${i.outcomes.needs} ${plural(i.outcomes.needs, "Necesidad nueva", "Necesidades nuevas")}`, `${i.outcomes.needs} new ${plural(i.outcomes.needs, "Need", "Needs")}`)] : []),
  ].join(" · ");
  const title = t("Tu semana", "Your week");
  const doc = `<!doctype html><html lang="${es ? "es" : "en"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title></head>`
    + `<body style="margin:0;padding:0;background:${C.paper}">`
    + `<div style="display:none;max-height:0;overflow:hidden;font-size:1px;line-height:1px;color:${C.paper}">${esc(lead)}</div>`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:${C.paper}"><tr><td align="center" style="padding:16px 8px">`
    + `<table role="presentation" width="640" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;max-width:640px;background:${C.surface};border:1px solid ${C.line}">`
    + `<tr><td bgcolor="${C.brand}" style="background:${C.brand};padding:20px 24px;${FONT};color:#ffffff"><div style="font-size:12px;line-height:16px;letter-spacing:.08em;font-weight:700;color:#cfe0ee">SOLU USA</div><div style="font-size:24px;line-height:30px;font-weight:700;color:#ffffff">${esc(title)}</div><div style="font-size:13px;line-height:18px;color:#cfe0ee">${esc(span.long)}</div></td></tr>`
    + html.join("")
    + `</table></td></tr></table></body></html>`;
  return { subject, preheader: lead, text: [`${title} · ${span.long}`, "", ...text].join("\n"), html: doc };
}

/** The look of SOLU's weekly emails, shared with the team's report (week-report-mail.ts). */
export { C as MAIL_C, FONT as MAIL_FONT, SMALL as MAIL_SMALL, CAPTION as MAIL_CAPTION, LABEL as MAIL_LABEL, esc as mailEsc };
