// LUNES DE PROSPECCIÓN (owner, 2026-12-22). Every Monday morning each person gives some time to prospect and to plan
// their week. They decide how much: it is a personal commitment to improve, never a quota. In that time they look at
// prospects still to explore, customers with no contact for a while, suppliers with no purchase for a while and
// replies to their emails that nobody has attended, and from there they set the objectives of their week.
//
// Pure rules, no database: which day the session falls on, which commitment was in force in a week, where the session
// stands, how the progress of an objective is counted and what SOLU suggests. The tone is support: facts and
// questions, no orders, no blame, no ranking between people.
import { isHoliday } from "./holidays";
import { QUIET_CUSTOMER_DAYS, weekStartOf } from "./week-rules";

type Txt = { es: string; en: string };
const DAY = 864e5;

/** The mark of the repeating block that is a person's «Lunes de prospección» (WorkSeries.kind). */
export const SERIES_KIND = "PROSPECT";
/** The invitation shown to whoever has no commitment: «Ahora no» keeps it out for a while (WorkSuggestionMark.key). */
export const INVITE_KEY = "monday:invite";

export const MONDAY = {
  /** What SOLU suggests, never sets by itself: 60 minutes at 8:00. */
  suggestMinutes: 60, suggestStart: 8 * 60,
  /** A supplier with at least one purchase and none for this many days. */
  supplierQuietDays: 90,
  /** A reply to one of our emails is offered while it is this recent. */
  mailWindowDays: 30,
  /** Lines of each list shown before «Ver las N más». */
  listFirst: 5,
  /** SOLU suggests up to this many objectives; the person decides. */
  goalsSuggest: 5, goalsMax: 12, targetMax: 500,
  /** «Ahora no» on the invitation keeps it out for this many days. */
  inviteSnoozeDays: 28,
} as const;

/** The company calendar day (Bogotá, UTC−5) an instant falls on, as a UTC-midnight day. */
export const bogotaDay = (at: Date) => new Date(Math.floor((at.getTime() - 5 * 3600000) / DAY) * DAY);
const key = (d: Date) => d.toISOString().slice(0, 10);

// ---------- The day of the session ----------

/** Monday; when Monday is a holiday or the person is away, the next working day of that same week. Null = the week
 *  has no working day for this person, so there is no session that week. */
export function sessionDay(weekStart: Date, away: (d: Date) => boolean = () => false): Date | null {
  for (let k = 0; k < 5; k++) {
    const d = new Date(weekStart.getTime() + k * DAY);
    if (!isHoliday(d) && !away(d)) return d;
  }
  return null;
}

// ---------- The commitment and its history ----------

/** One row of the commitment (a WorkSeries with kind PROSPECT). A change never rewrites a row: it stops the row in
 *  force and opens a new one from that week, so each week keeps what was committed then. */
export type CommitRow = { id: string; startMin: number; minutes: number; startsOn: Date; pausedAt: Date | null; endedAt: Date | null; createdAt: Date; skipped: Date[] };

const stopOf = (r: CommitRow) => { const xs = [r.pausedAt, r.endedAt].filter((x): x is Date => !!x); return xs.length ? new Date(Math.min(...xs.map((x) => x.getTime()))) : null; };
const newest = (a: CommitRow, b: CommitRow) => b.startsOn.getTime() - a.startsOn.getTime() || b.createdAt.getTime() - a.createdAt.getTime();

/** The commitment in force in a week: the newest row that had started by then and had not been paused or replaced
 *  before that week. A row stopped during a week no longer counts for that week (the change is valid from it). */
export function commitmentFor(rows: CommitRow[], weekStart: Date): CommitRow | null {
  const w = weekStart.getTime();
  return rows.filter((r) => {
    if (weekStartOf(r.startsOn).getTime() > w) return false;
    const stop = stopOf(r);
    return !stop || weekStartOf(bogotaDay(stop)).getTime() > w;
  }).sort(newest)[0] ?? null;
}

export type CommitState = { state: "on" | "paused"; row: CommitRow } | { state: "none"; row: null };
/** Where the commitment stands in a week: in force, paused by the person (with what it was, to resume it), or never set. */
export function commitState(rows: CommitRow[], weekStart: Date): CommitState {
  const on = commitmentFor(rows, weekStart);
  if (on) return { state: "on", row: on };
  const paused = rows.filter((r) => r.pausedAt && !r.endedAt).sort(newest)[0];
  return paused ? { state: "paused", row: paused } : { state: "none", row: null };
}

/** The person took this week's block out by hand: it is not made again for that week. */
export const removedThisWeek = (row: CommitRow | null, weekStart: Date) => !!row && row.skipped.some((d) => key(d) === key(weekStart));

// ---------- The session of a week ----------

export type SessionBlock = { id: string; day: Date; start: number | null; minutes: number; done: boolean; result: string | null; real: number; running: boolean };
/** none: no commitment · off: no working day that week · removed: the person took the block out · upcoming / today:
 *  the day of the session · late: its day passed and the week is still going, so it can still be done · done ·
 *  past: the week ended without it. */
export type SessionState = "none" | "off" | "removed" | "upcoming" | "today" | "late" | "done" | "past";

export function sessionState(i: { hasCommit: boolean; block: SessionBlock | null; day: Date | null; removed: boolean; today: Date; weekStart: Date }): SessionState {
  const t = i.today.getTime();
  const over = i.weekStart.getTime() + 7 * DAY <= t;
  if (i.block) {
    if (i.block.done) return "done";
    if (over) return "past";
    const d = i.block.day.getTime();
    return d > t ? "upcoming" : d === t ? "today" : "late";
  }
  if (!i.hasCommit) return "none";
  if (over) return "past";
  if (i.removed) return "removed";
  if (!i.day) return "off";
  const d = i.day.getTime();
  return d > t ? "upcoming" : d === t ? "today" : "late";
}

/** The session counts as held when the person told real time on it, or closed it with a result other than «No fue
 *  necesario». Opening the page is not holding it. */
export const sessionHeld = (b: Pick<SessionBlock, "done" | "result" | "real"> | null) => !!b && (b.real > 0 || (b.done && b.result !== "UNNEEDED"));

/** A change of the commitment also changes this week's block only while the person has not started it. Once there is
 *  real time, a running timer or a result, this week stays as it was and the change is valid from the next one. */
export const blockUntouched = (b: Pick<SessionBlock, "done" | "real" | "running"> | null) => !!b && !b.done && b.real === 0 && !b.running;

// ---------- The four lists ----------

export type ListKey = "prospects" | "quiet" | "suppliers" | "mail";
export const LISTS: ListKey[] = ["prospects", "quiet", "suppliers", "mail"];
export const LIST: Record<ListKey, { name: Txt; empty: Txt; prefix: string }> = {
  prospects: { name: { es: "Prospectos por explorar", en: "Prospects to explore" }, empty: { es: "No tienes prospectos revelados sin explorar.", en: "You have no revealed prospects left to explore." }, prefix: "prospect:" },
  quiet: { name: { es: "Clientes sin contactar", en: "Customers with no contact" }, empty: { es: `Ninguno de tus clientes lleva ${QUIET_CUSTOMER_DAYS} días o más sin contacto registrado.`, en: `None of your customers has gone ${QUIET_CUSTOMER_DAYS} days or more with no contact on record.` }, prefix: "quiet:" },
  suppliers: { name: { es: "Proveedores sin compras recientes", en: "Suppliers with no recent purchase" }, empty: { es: `Ningún proveedor de tus Necesidades lleva ${MONDAY.supplierQuietDays} días o más sin compras.`, en: `No supplier of your Needs has gone ${MONDAY.supplierQuietDays} days or more with no purchase.` }, prefix: "supplier:" },
  mail: { name: { es: "Correos pendientes", en: "Emails waiting" }, empty: { es: "No hay respuestas sin atender a correos enviados desde SOLU.", en: "There are no unattended replies to emails sent from SOLU." }, prefix: "mail:" },
};
export const listOf = (k: string): ListKey | null => LISTS.find((l) => k.startsWith(LIST[l].prefix)) ?? null;

/** A supplier is offered when it was bought from at least once and not in the last 90 days. */
export const supplierQuiet = (last: Date | null, now: Date) => !!last && Math.floor((now.getTime() - last.getTime()) / DAY) >= MONDAY.supplierQuietDays;
/** A customer counted as inactive when contacted: 45 days or more since the contact before (or since it was created). */
export const wasQuiet = (contactAt: Date, prev: Date | null, created: Date) => (contactAt.getTime() - (prev ?? created).getTime()) / DAY >= QUIET_CUSTOMER_DAYS;

export type ReplyIn = { id: string; toAddr: string; refKind: string; refId: string; repliedAt: Date; replyFrom: string | null };
export type SentIn = { toAddr: string; refKind?: string | null; refId?: string | null; at: Date };
const addr = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
/** When a reply was answered from SOLU: the first email that went out after it to the same address (the one we wrote
 *  to or the one that answered), or about the same record. Null = SOLU has no fact that it was answered. */
export function answeredAt(r: ReplyIn, later: SentIn[]): Date | null {
  const hits = later.filter((s) => s.at.getTime() > r.repliedAt.getTime() && (addr(s.toAddr) === addr(r.toAddr) || (!!r.replyFrom && addr(s.toAddr) === addr(r.replyFrom)) || (!!s.refKind && s.refKind === r.refKind && s.refId === r.refId)));
  return hits.length ? new Date(Math.min(...hits.map((s) => s.at.getTime()))) : null;
}

/** Where the record behind a reply opens. */
export function replyHref(m: { refKind: string; refId: string; dealId: string | null; supplierId: string | null; accountId: string | null }): string {
  if (m.refKind === "RFQR") return `/localizar/ofertas/nueva?rfqr=${m.refId}`;
  if (m.refKind === "SPO") return `/compras/${m.refId}`;
  if (m.refKind === "QUOTE") return `/cotizaciones/${m.refId}`;
  if (m.refKind === "INVOICE") return `/administracion/cobrar?f=${m.refId}`;
  if (m.refKind === "FOLLOWUPS") return `/cotizaciones/seguimientos?a=${m.refId}`;
  if (m.refKind === "LEAD") return `/correo/nuevo?tpl=SELLER&id=${m.refId}`;
  if (m.dealId) return `/deals/${m.dealId}`;
  if (m.supplierId) return `/suppliers/${m.supplierId}`;
  if (m.accountId) return `/accounts/${m.accountId}`;
  return "/correo/respuestas";
}

// ---------- Objectives of the week ----------

export const GOAL_KINDS = ["QUIET_CUSTOMERS", "PROSPECTS", "SUPPLIERS", "MAIL_REPLIES", "NEEDS", "PROPOSALS", "OTHER"] as const;
export type GoalKind = (typeof GOAL_KINDS)[number];
export const isGoalKind = (v: unknown): v is GoalKind => typeof v === "string" && (GOAL_KINDS as readonly string[]).includes(v);
export type RefKind = "ACCOUNT" | "SUPPLIER" | "PROSPECT" | "DEAL" | "MAIL";

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
/** `counts`: how SOLU counts the progress, said to the person; null = SOLU has no fact for it, it is marked by hand.
 *  `ref`: the kind of record an objective of this type about ONE thing is tied to. */
export const GOAL: Record<GoalKind, { name: Txt; text: (n: number) => Txt; one: (who: string) => Txt; counts: Txt | null; ref: RefKind | null }> = {
  QUIET_CUSTOMERS: {
    name: { es: "Contactar clientes inactivos", en: "Contact inactive customers" },
    text: (n) => ({ es: `Contactar ${n} ${plural(n, "cliente inactivo", "clientes inactivos")}`, en: `Contact ${n} inactive ${plural(n, "customer", "customers")}` }),
    one: (who) => ({ es: `Contactar a ${who}`, en: `Contact ${who}` }),
    counts: { es: `SOLU cuenta tus clientes que llevaban ${QUIET_CUSTOMER_DAYS} días o más sin contacto y esta semana tienen una llamada, reunión o correo registrado por ti.`, en: `SOLU counts your customers that had gone ${QUIET_CUSTOMER_DAYS} days or more with no contact and this week have a call, meeting or email recorded by you.` },
    ref: "ACCOUNT",
  },
  PROSPECTS: {
    name: { es: "Explorar prospectos", en: "Explore prospects" },
    text: (n) => ({ es: `Explorar ${n} ${plural(n, "prospecto", "prospectos")}`, en: `Explore ${n} ${plural(n, "prospect", "prospects")}` }),
    one: (who) => ({ es: `Explorar a ${who}`, en: `Explore ${who}` }),
    counts: { es: "SOLU cuenta los prospectos que esta semana pasaste a Mercado o descartaste.", en: "SOLU counts the prospects you passed to Market or dismissed this week." },
    ref: "PROSPECT",
  },
  SUPPLIERS: {
    name: { es: "Retomar proveedores", en: "Pick suppliers up again" },
    text: (n) => ({ es: `Retomar ${n} ${plural(n, "proveedor", "proveedores")}`, en: `Pick up ${n} ${plural(n, "supplier", "suppliers")} again` }),
    one: (who) => ({ es: `Retomar a ${who}`, en: `Pick ${who} up again` }),
    counts: { es: `SOLU cuenta los proveedores sin compras en ${MONDAY.supplierQuietDays} días a los que esta semana les salió un correo desde SOLU o una orden de compra, en tus Necesidades.`, en: `SOLU counts the suppliers with no purchase in ${MONDAY.supplierQuietDays} days that this week got an email from SOLU or a purchase order, on your Needs.` },
    ref: "SUPPLIER",
  },
  MAIL_REPLIES: {
    name: { es: "Responder correos", en: "Answer emails" },
    text: (n) => ({ es: `Responder ${n} ${plural(n, "correo pendiente", "correos pendientes")}`, en: `Answer ${n} waiting ${plural(n, "email", "emails")}` }),
    one: (who) => ({ es: `Responder a ${who}`, en: `Answer ${who}` }),
    counts: { es: "SOLU cuenta las respuestas pendientes a las que esta semana les siguió un correo enviado desde SOLU. Las que marcas con «Ya la atendí» quedan como marcadas a mano.", en: "SOLU counts the waiting replies that were followed this week by an email sent from SOLU. The ones you mark \"Already attended\" show as marked by hand." },
    ref: "MAIL",
  },
  NEEDS: {
    name: { es: "Generar Necesidades", en: "Create Needs" },
    text: (n) => ({ es: `Generar ${n} ${plural(n, "Necesidad", "Necesidades")}`, en: `Create ${n} ${plural(n, "Need", "Needs")}` }),
    one: (who) => ({ es: `Generar una Necesidad con ${who}`, en: `Create a Need with ${who}` }),
    counts: { es: "SOLU cuenta tus Necesidades nuevas de esta semana, las mismas del Cierre de la semana.", en: "SOLU counts your new Needs of this week, the same ones the closing of the week shows." },
    ref: null,
  },
  PROPOSALS: {
    name: { es: "Enviar propuestas", en: "Send proposals" },
    text: (n) => ({ es: `Enviar ${n} ${plural(n, "propuesta", "propuestas")}`, en: `Send ${n} ${plural(n, "proposal", "proposals")}` }),
    one: (who) => ({ es: `Enviar la propuesta de ${who}`, en: `Send the proposal for ${who}` }),
    counts: { es: "SOLU cuenta tus propuestas presentadas esta semana, las mismas del Cierre de la semana.", en: "SOLU counts your proposals presented this week, the same ones the closing of the week shows." },
    ref: "DEAL",
  },
  OTHER: {
    name: { es: "Otro", en: "Other" },
    text: () => ({ es: "", en: "" }),
    one: (who) => ({ es: who, en: who }),
    counts: null,
    ref: null,
  },
};
/** The type of objective a line of each list becomes. */
export const GOAL_OF_LIST: Record<ListKey, GoalKind> = { prospects: "PROSPECTS", quiet: "QUIET_CUSTOMERS", suppliers: "SUPPLIERS", mail: "MAIL_REPLIES" };
export const clampTarget = (n: number) => Math.max(1, Math.min(MONDAY.targetMax, Math.round(Number.isFinite(n) ? n : 1)));

/** What SOLU has on record for one person's week. Every list holds ids, so nothing is counted twice. */
export type GoalFacts = {
  /** my customers with a contact recorded by me this week */ contacted: string[];
  /** …of those, the ones that had gone 45 days or more without contact */ quietContacted: string[];
  /** prospects I passed to Mercado or dismissed this week */ prospectsDecided: string[];
  /** suppliers that got an email from SOLU or a purchase order this week, on my Needs */ suppliersTouched: string[];
  /** …of those, the ones with an earlier purchase and none in the 90 days before */ suppliersResumed: string[];
  /** replies that were followed this week by an email sent from SOLU */ repliesAnswered: string[];
  /** replies I marked «Ya la atendí» this week: my word, not a fact SOLU has */ repliesMarked: string[];
  needs: number; proposals: number;
  /** Needs with a proposal presented this week */ proposalDeals: string[];
  /** the customer of each new Need of this week, and of each proposal presented (one entry per Need or proposal) */ needAccounts: string[]; proposalAccounts: string[];
};
export const NO_FACTS: GoalFacts = { contacted: [], quietContacted: [], prospectsDecided: [], suppliersTouched: [], suppliersResumed: [], repliesAnswered: [], repliesMarked: [], needs: 0, proposals: 0, proposalDeals: [], needAccounts: [], proposalAccounts: [] };

export type GoalIn = { kind: string; target: number; manual: number; refKind: string | null; refId: string | null };
/** `recorded`: what SOLU counted from facts · `manual`: what the person marked by hand («marcado a mano») ·
 *  `counted`: SOLU has a fact for this objective (false = it can only be marked by hand). Nothing is ever estimated. */
export type Progress = { recorded: number; manual: number; total: number; target: number; counted: boolean };

/** An objective about ONE record counts only what is on record about it. When the record is of a kind this type of
 *  objective has no fact for (a supplier on «Generar Necesidades», say), SOLU says so and the person marks it by hand:
 *  a silent zero would read as "nothing happened". */
export function goalProgress(g: GoalIn, f: GoalFacts): Progress {
  const one = (hit: boolean) => (hit ? 1 : 0);
  const id = g.refId, is = (k: RefKind) => g.refKind === k;
  const times = (xs: string[]) => xs.filter((x) => x === id).length;
  let recorded = 0, extra = 0, counted = true;
  if (g.kind === "QUIET_CUSTOMERS") { if (!id) recorded = f.quietContacted.length; else if (is("ACCOUNT")) recorded = one(f.contacted.includes(id)); else counted = false; }
  else if (g.kind === "PROSPECTS") { if (!id) recorded = f.prospectsDecided.length; else if (is("PROSPECT")) recorded = one(f.prospectsDecided.includes(id)); else counted = false; }
  else if (g.kind === "SUPPLIERS") { if (!id) recorded = f.suppliersResumed.length; else if (is("SUPPLIER")) recorded = one(f.suppliersTouched.includes(id)); else counted = false; }
  else if (g.kind === "MAIL_REPLIES") {
    const marked = f.repliesMarked.filter((m) => !f.repliesAnswered.includes(m));
    if (!id) { recorded = f.repliesAnswered.length; extra = marked.length; }
    else if (is("MAIL")) { recorded = one(f.repliesAnswered.includes(id)); extra = one(marked.includes(id)); }
    else counted = false;
  } else if (g.kind === "NEEDS") { if (!id) recorded = f.needs; else if (is("ACCOUNT")) recorded = times(f.needAccounts); else counted = false; }
  else if (g.kind === "PROPOSALS") { if (!id) recorded = f.proposals; else if (is("DEAL")) recorded = one(f.proposalDeals.includes(id)); else if (is("ACCOUNT")) recorded = times(f.proposalAccounts); else counted = false; }
  else counted = false;
  const manual = Math.max(0, g.manual) + extra;
  return { recorded, manual, total: recorded + manual, target: g.target, counted };
}

/** «Llevas 2 de 3» and, apart, what was marked by hand. Never a percentage that hides where the number comes from. */
export function progressText(p: Progress, es: boolean) {
  const head = es ? `Llevas ${p.total} de ${p.target}` : `${p.total} of ${p.target} so far`;
  const hand = p.manual > 0 ? (es ? `${p.manual} ${plural(p.manual, "marcado", "marcados")} a mano` : `${p.manual} marked by hand`) : "";
  const fact = p.counted && p.recorded > 0 && p.manual > 0 ? (es ? `${p.recorded} ${plural(p.recorded, "registrado", "registrados")} en SOLU` : `${p.recorded} on record in SOLU`) : "";
  return [head, [fact, hand].filter(Boolean).join(" · ")].filter(Boolean).join(" · ");
}

export type SuggestIn = { replies: number; quiet: number; prospects: number; suppliers: number; /** the person's own weekly average of the weeks before; null = no earlier week */ avgNeeds: number | null; avgProposals: number | null; /** types that already have an objective this week */ have: string[] };
export type Suggested = { kind: GoalKind; target: number; why: Txt };
const fig = (n: number, es: boolean) => new Intl.NumberFormat(es ? "es-CO" : "en-US", { maximumFractionDigits: 1 }).format(n);

/** Up to five objectives, each from something on record: first what people are waiting for (replies), then the future
 *  to build (customers, prospects, suppliers), then the person's own pace (Needs, proposals). A type that already has
 *  an objective this week is not suggested again, and nothing is suggested from nothing.
 *  The four first speak about the person's own list on this page (what is in it now), so the figure is always the one they see. */
export function suggestGoals(i: SuggestIn): Suggested[] {
  const out: Suggested[] = [];
  if (i.replies > 0) out.push({ kind: "MAIL_REPLIES", target: Math.min(i.replies, 5), why: { es: i.replies === 1 ? "Tu lista tiene 1 respuesta sin atender." : `Tu lista tiene ${i.replies} respuestas sin atender.`, en: i.replies === 1 ? "Your list has 1 unattended reply." : `Your list has ${i.replies} unattended replies.` } });
  if (i.quiet > 0) out.push({ kind: "QUIET_CUSTOMERS", target: Math.min(i.quiet, 3), why: { es: i.quiet === 1 ? `Tu lista tiene 1 cliente con ${QUIET_CUSTOMER_DAYS} días o más sin contacto.` : `Tu lista tiene ${i.quiet} clientes con ${QUIET_CUSTOMER_DAYS} días o más sin contacto.`, en: i.quiet === 1 ? `Your list has 1 customer with ${QUIET_CUSTOMER_DAYS} days or more with no contact.` : `Your list has ${i.quiet} customers with ${QUIET_CUSTOMER_DAYS} days or more with no contact.` } });
  if (i.prospects > 0) out.push({ kind: "PROSPECTS", target: Math.min(i.prospects, 5), why: { es: i.prospects === 1 ? "Tu lista tiene 1 prospecto revelado sin explorar." : `Tu lista tiene ${i.prospects} prospectos revelados sin explorar.`, en: i.prospects === 1 ? "Your list has 1 revealed prospect left to explore." : `Your list has ${i.prospects} revealed prospects left to explore.` } });
  if (i.suppliers > 0) out.push({ kind: "SUPPLIERS", target: Math.min(i.suppliers, 2), why: { es: i.suppliers === 1 ? `Tu lista tiene 1 proveedor con ${MONDAY.supplierQuietDays} días o más sin compras.` : `Tu lista tiene ${i.suppliers} proveedores con ${MONDAY.supplierQuietDays} días o más sin compras.`, en: i.suppliers === 1 ? `Your list has 1 supplier with ${MONDAY.supplierQuietDays} days or more with no purchase.` : `Your list has ${i.suppliers} suppliers with ${MONDAY.supplierQuietDays} days or more with no purchase.` } });
  if (i.avgNeeds != null && i.avgNeeds > 0) out.push({ kind: "NEEDS", target: Math.max(1, Math.ceil(i.avgNeeds)), why: { es: `En tus semanas anteriores generaste en promedio ${fig(i.avgNeeds, true)} Necesidades por semana.`, en: `In your earlier weeks you created ${fig(i.avgNeeds, false)} Needs a week on average.` } });
  if (i.avgProposals != null && i.avgProposals > 0) out.push({ kind: "PROPOSALS", target: Math.max(1, Math.ceil(i.avgProposals)), why: { es: `En tus semanas anteriores enviaste en promedio ${fig(i.avgProposals, true)} propuestas por semana.`, en: `In your earlier weeks you sent ${fig(i.avgProposals, false)} proposals a week on average.` } });
  return out.filter((s) => !i.have.includes(s.kind)).slice(0, MONDAY.goalsSuggest);
}

// ---------- Words ----------

/** "Cada lunes, 60 min desde las 08:00." */
export function commitText(minutes: number, startMin: number, es: boolean) {
  const hh = `${String(Math.floor(startMin / 60)).padStart(2, "0")}:${String(startMin % 60).padStart(2, "0")}`;
  const h = Math.floor(minutes / 60), m = minutes % 60;
  const dur = h ? `${h} h${m ? ` ${String(m).padStart(2, "0")}` : ""}` : `${m} min`;
  return es ? `Cada lunes, ${dur} desde las ${hh}` : `Every Monday, ${dur} from ${hh}`;
}

/** The name of the block, as the person sees it in Mi semana and in Hoy. */
export const SESSION_TITLE: Txt = { es: "Lunes de prospección", en: "Prospecting Monday" };
/** What the person reads about who else sees this: their own commitment, said plainly. */
export const WHO_SEES: Txt = {
  es: "Es tu compromiso contigo. Tu líder y Gerencia solo podrán ver cuánto tiempo te comprometiste, tus objetivos de la semana y su resultado; nunca tu agenda, tus otros bloques ni lo que anotas en tus cierres.",
  en: "It is your commitment to yourself. Your leader and Management will only be able to see how much time you committed, your objectives of the week and their result; never your agenda, your other blocks or what you note in your closings.",
};
