// LUNES DE PROSPECCIÓN (owner, 2026-12-22). Every Monday morning each person gives some time to prospect and to plan
// their week. They decide how much: it is a personal commitment to improve, never a quota. In that time they look at
// prospects still to explore, customers with no contact for a while, suppliers with no purchase for a while and
// replies to their emails that nobody has attended, and from there they set the objectives of their week.
//
// Pure rules, no database: which day the session falls on, which commitment was in force in a week, where the session
// stands, how the progress of an objective is counted and what SOLU suggests. The tone is support: facts and
// questions, no orders, no blame, no ranking between people.
import { isHoliday } from "./holidays";
import { hm, QUIET_CUSTOMER_DAYS, weekStartOf } from "./week-rules";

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
  /** The leader's view shows this many earlier weeks of each person, beside the one in view. */
  teamWeeks: 6,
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

// ---------- The review of the week (delivery 2: inside «Cierre de la semana») ----------

/** The progress as the review tells it: the same figures, without «llevas» (the week may be over). */
export function reviewProgressText(p: Progress, es: boolean) {
  const rest = progressText(p, es).split(" · ").slice(1).join(" · ");
  const head = es ? `Avance: ${p.total} de ${p.target}` : `Progress: ${p.total} of ${p.target}`;
  return rest ? `${head} · ${rest}` : head;
}

export const RESULTS = ["MET", "PARTIAL", "MISSED"] as const;
export type GoalResult = (typeof RESULTS)[number];
export const isResult = (v: unknown): v is GoalResult => typeof v === "string" && (RESULTS as readonly string[]).includes(v);
/** The owner's three words. `sig`: the tone of the mark — «No cumplido» is a fact, never an alarm, so it is grey. */
export const RESULT: Record<GoalResult, { name: Txt; sig: "ok" | "info" | "wait" }> = {
  MET: { name: { es: "Cumplido", en: "Met" }, sig: "ok" },
  PARTIAL: { name: { es: "Parcial", en: "Partly met" }, sig: "info" },
  MISSED: { name: { es: "No cumplido", en: "Not met" }, sig: "wait" },
};

/** The person's last working day of a week (Monday to Friday, no holiday, not away). Null = the week has none. */
export function lastWorkDay(weekStart: Date, away: (d: Date) => boolean = () => false): Date | null {
  for (let k = 4; k >= 0; k--) {
    const d = new Date(weekStart.getTime() + k * DAY);
    if (!isHoliday(d) && !away(d)) return d;
  }
  return null;
}

/** The week is ending or over: from the person's last working day of it on (Friday, when the week has none). */
export function weekEnding(weekStart: Date, today: Date, away: (d: Date) => boolean = () => false): boolean {
  const last = lastWorkDay(weekStart, away) ?? new Date(weekStart.getTime() + 4 * DAY);
  return today.getTime() >= last.getTime();
}

/** What SOLU proposes for an objective; the person confirms it or says otherwise. Reached is met, at any moment.
 *  For the rest SOLU waits until the week is ending (before that it is still going), and it proposes nothing where
 *  it has no fact and nothing was marked: only the person knows how that one went. */
export function proposeResult(p: Pick<Progress, "total" | "target" | "counted">, ending: boolean): GoalResult | null {
  if (p.total >= p.target) return "MET";
  if (!ending) return null;
  if (p.total > 0) return "PARTIAL";
  return p.counted ? "MISSED" : null;
}

/** Only what was partly met or not met can go on to the next Monday. */
export const canCarry = (state: GoalResult | null) => state === "PARTIAL" || state === "MISSED";

/** The week an objective goes on to: the one after the week reviewed, never one already gone. */
export function carryWeek(weekStart: Date, thisWeek: Date): Date {
  const next = new Date(weekStart.getTime() + 7 * DAY);
  return next.getTime() > thisWeek.getTime() ? next : thisWeek;
}

/** The objective that goes on asks for what was left (never less than 1). Its words follow the new number when
 *  they were SOLU's own; the person's own words stay as they wrote them. */
export function carriedGoal(g: { kind: string; text: string; target: number }, total: number, es: boolean): { text: string; target: number } {
  const target = clampTarget(Math.max(1, g.target - Math.max(0, total)));
  const k = isGoalKind(g.kind) ? GOAL[g.kind] : null;
  const was = k ? k.text(g.target) : null;
  const solus = !!was && !!was.es && (g.text === was.es || g.text === was.en);
  return { text: solus ? (es ? k!.text(target).es : k!.text(target).en) : g.text, target };
}

/** The figures kept when the week was closed, read back as progress. Null = that week was not closed with them. */
export function frozenProgress(g: { target: number; closedAt: Date | null; closedRecorded: number | null; closedManual: number | null; closedCounted: boolean | null }): Progress | null {
  if (g.closedAt == null || g.closedRecorded == null || g.closedManual == null) return null;
  return { recorded: g.closedRecorded, manual: g.closedManual, total: g.closedRecorded + g.closedManual, target: g.target, counted: g.closedCounted ?? true };
}

/** How the objectives of a week stand: confirmed by the person, by result, and still to confirm. */
export function reviewTally(states: (GoalResult | null)[]) {
  const n = (r: GoalResult) => states.filter((s) => s === r).length;
  return { all: states.length, met: n("MET"), partial: n("PARTIAL"), missed: n("MISSED"), open: states.filter((s) => s == null).length };
}
export function tallyText(states: (GoalResult | null)[], es: boolean): string {
  const t = reviewTally(states);
  if (!t.all) return "";
  const parts = [
    t.met ? (es ? `${t.met} ${plural(t.met, "cumplido", "cumplidos")}` : `${t.met} met`) : "",
    t.partial ? (es ? `${t.partial} ${plural(t.partial, "parcial", "parciales")}` : `${t.partial} partly met`) : "",
    t.missed ? (es ? `${t.missed} no ${plural(t.missed, "cumplido", "cumplidos")}` : `${t.missed} not met`) : "",
    t.open ? (es ? `${t.open} por confirmar` : `${t.open} to confirm`) : "",
  ].filter(Boolean);
  return `${es ? `${t.all} ${plural(t.all, "objetivo", "objetivos")}` : `${t.all} ${plural(t.all, "objective", "objectives")}`}: ${parts.join(" · ")}`;
}

/** The time of the session in one sentence: what was committed and what it really took. Facts only. */
export function reviewTime(i: { committed: number | null; real: number; held: boolean; state: SessionState; paused: boolean; isCurrent: boolean }, es: boolean): string {
  if (i.state === "off") return es ? "Esa semana no tuvo un día hábil para ti, así que no hubo sesión." : "That week had no working day for you, so there was no session.";
  if (i.committed == null) {
    if (!i.isCurrent) return es ? "Esa semana no tenías un compromiso en marcha." : "That week you had no commitment under way.";
    return i.paused ? (es ? "Tu compromiso está en pausa." : "Your commitment is paused.") : es ? "Aún no has definido tu compromiso." : "You have not set your commitment yet.";
  }
  const c = hm(i.committed);
  if (i.real > 0) return es ? `Te comprometiste a ${c} y tu sesión tuvo ${hm(i.real)} de tiempo real.` : `You committed ${c} and your session took ${hm(i.real)} of real time.`;
  if (i.held) return es ? `Te comprometiste a ${c}. Cerraste la sesión sin anotar tiempo real.` : `You committed ${c}. You closed the session with no real time noted.`;
  if (i.state === "removed") return es ? `Te comprometiste a ${c}. Quitaste el bloque de esta semana y la sesión no tiene tiempo real.` : `You committed ${c}. You took this week's block out and the session has no real time.`;
  if (i.isCurrent) return es ? `Te comprometiste a ${c}. La sesión aún no tiene tiempo real; la semana sigue.` : `You committed ${c}. The session has no real time yet; the week is still going.`;
  return es ? `Te comprometiste a ${c}. La sesión de esa semana no tiene tiempo real anotado.` : `You committed ${c}. That week's session has no real time noted.`;
}

/** What the person reads about who else sees the review. The words they add stay with them. */
export const WHO_SEES_REVIEW: Txt = {
  es: "Tu líder, Dirección Comercial y Gerencia ven solo el tiempo comprometido y real de tu sesión, tus objetivos y cómo quedaron. Lo que escribes en «¿Qué pasó?» y lo que anotas al cerrar es solo para ti.",
  en: "Your leader, the Commercial Director and Management see only the committed and real time of your session, your objectives and how they ended. What you write under \"What happened?\" and what you note when closing is only for you.",
};

// ---------- What the leader sees (delivery 3) ----------
// One line per person: the time they chose, the real time of their session, whether it was held, their objectives
// and how they ended, and their own earlier weeks. Never the agenda, another block or a note. Facts in neutral words:
// «sin compromiso definido» and «no ha cerrado la semana» are states, not faults; nobody is set beside anybody.

/** The time of one week's session, as the person's review and the leader's view both read it. */
export type WeekTime = { committed: number | null; real: number; held: boolean; state: SessionState; paused: boolean };
export function weekTime(commit: CommitState, block: SessionBlock | null, state: SessionState): WeekTime {
  return { committed: block ? block.minutes : commit.state === "on" ? commit.row.minutes : null, real: block?.real ?? 0, held: sessionHeld(block), state, paused: commit.state === "paused" };
}
/** Where the session of one week stands, from the rows alone: the same steps the person's own page follows. */
export function weekSession(i: { rows: CommitRow[]; block: SessionBlock | null; weekStart: Date; today: Date; away: (d: Date) => boolean }): WeekTime {
  const c = commitState(i.rows, i.weekStart);
  const day = sessionDay(i.weekStart, i.away);
  const state = sessionState({ hasCommit: c.state === "on", block: i.block, day, removed: c.state === "on" && removedThisWeek(c.row, i.weekStart), today: i.today, weekStart: i.weekStart });
  return weekTime(c, i.block, state);
}

/** One person in one week, as the leader reads it. `goals` = how each objective ended (null = not confirmed yet). */
export type TeamCell = WeekTime & { week: string; isCurrent: boolean; goals: (GoalResult | null)[]; closed: boolean };

/** «1 h», «Sin compromiso definido» or «Compromiso en pausa». */
export function teamCommitted(c: Pick<TeamCell, "committed" | "paused" | "isCurrent">, es: boolean): { text: string; none: boolean } {
  if (c.committed != null) return { text: hm(c.committed), none: false };
  if (c.isCurrent && c.paused) return { text: es ? "Compromiso en pausa" : "Commitment paused", none: true };
  return { text: es ? "Sin compromiso definido" : "No commitment set", none: true };
}
/** The real time of the session. A session closed with no time told says so; it is not shown as zero. */
export function teamReal(c: Pick<TeamCell, "real" | "held">, es: boolean): string {
  return c.real > 0 ? hm(c.real) : c.held ? (es ? "Sin tiempo anotado" : "No time noted") : "—";
}
/** Whether the session was held, as a fact. A week still going is «aún no», never a miss. */
export function teamSession(c: Pick<TeamCell, "committed" | "held" | "state" | "isCurrent">, es: boolean): { text: string; held: boolean } {
  if (c.held) return { text: es ? "Hecha" : "Held", held: true };
  if (c.state === "off") return { text: c.isCurrent ? (es ? "Sin día hábil esta semana" : "No working day this week") : es ? "Sin día hábil esa semana" : "No working day that week", held: false };
  if (c.committed == null) return { text: "—", held: false };
  return { text: c.isCurrent ? (es ? "Aún no; la semana sigue" : "Not yet; the week is still going") : es ? "Sin sesión esa semana" : "No session that week", held: false };
}
/** The objectives of the week in one line, or that there are none. */
export function teamGoals(c: Pick<TeamCell, "goals" | "isCurrent">, es: boolean): string {
  return c.goals.length ? tallyText(c.goals, es) : c.isCurrent ? (es ? "Sin objetivos esta semana" : "No objectives this week") : es ? "Sin objetivos esa semana" : "No objectives that week";
}
/** The closing of the week, said as it is: not having closed is not having closed, and nothing else. */
export function teamClosed(c: Pick<TeamCell, "closed" | "isCurrent">, es: boolean): string {
  if (c.closed) return es ? "Cerró la semana" : "Closed the week";
  return c.isCurrent ? (es ? "No ha cerrado la semana" : "Has not closed the week") : es ? "No cerró la semana" : "Did not close the week";
}
/** The team in four counts. Counts of people, never an order of people. */
export function teamCounts(cells: TeamCell[]) {
  return { people: cells.length, committed: cells.filter((c) => c.committed != null).length, held: cells.filter((c) => c.held).length, withGoals: cells.filter((c) => c.goals.length > 0).length, closed: cells.filter((c) => c.closed).length };
}
/** The earlier weeks worth showing for one person: from their first week with a commitment or with an objective.
 *  A week before that says nothing about them, so it is not shown as «sin compromiso». `weeks` come newest first. */
export function historyWeeks(weeks: string[], firstCommit: Date | null, goalWeeks: string[]): string[] {
  const starts = [firstCommit ? key(weekStartOf(firstCommit)) : null, ...goalWeeks].filter((x): x is string => !!x).sort();
  return starts.length ? weeks.filter((w) => w >= starts[0]) : [];
}

/** What the leader reads at the top of the view: what is there, and what is not. */
export const LEADER_SEES: Txt = {
  es: "Aquí ves solo el compromiso de cada persona, el tiempo de su sesión del lunes, sus objetivos y cómo quedaron. No ves su agenda, sus otros bloques, lo que escribió en «¿Qué pasó?» ni sus notas de cierre. Cada persona lee en su propia pantalla lo mismo que tú ves de ella.",
  en: "Here you see only each person's commitment, the time of their Monday session, their objectives and how they ended. You do not see their agenda, their other blocks, what they wrote under \"What happened?\" or their closing notes. Each person reads on their own screen the same you see about them.",
};
/** Why the view exists, in one line. */
export const TEAM_PURPOSE: Txt = {
  es: "Es el compromiso de cada persona consigo misma. Esta pantalla sirve para acompañar y conversar; las personas van en orden alfabético y cada una se lee frente a sus propias semanas.",
  en: "It is each person's commitment to themselves. This screen is for accompanying and talking; people are in alphabetical order and each one is read against their own weeks.",
};
/** Who reads the person's row, by name where SOLU has one: their leader(s) on record in Equipo, and the two roles. */
export function seenBy(leaders: string[], es: boolean): string {
  const names = leaders.length ? new Intl.ListFormat(es ? "es" : "en", { style: "long", type: "conjunction" }).format(leaders) : "";
  if (!leaders.length) return es ? "La leen Dirección Comercial y Gerencia. Hoy no tienes un líder registrado en Equipo." : "The Commercial Director and Management read it. You have no leader on record in Team today.";
  return es ? `La leen ${names} (${leaders.length === 1 ? "tu líder" : "tus líderes"} en Equipo), Dirección Comercial y Gerencia.` : `${names} (your ${leaders.length === 1 ? "leader" : "leaders"} in Team), the Commercial Director and Management read it.`;
}
/** What the person reads above their own row. */
export const OWN_ROW: Txt = {
  es: "Es exactamente lo que ven de tu Lunes de prospección, con las mismas palabras y las mismas cifras. Nada más sale de tu pantalla: ni tu agenda, ni tus otros bloques, ni lo que escribes en «¿Qué pasó?», ni tus notas de cierre.",
  en: "It is exactly what is seen of your Prospecting Monday, in the same words and with the same figures. Nothing else leaves your screen: not your agenda, not your other blocks, not what you write under \"What happened?\", not your closing notes.",
};
/** How an objective nobody confirmed reads to the leader: SOLU's proposal is between SOLU and the person. */
export const UNCONFIRMED: Txt = { es: "Por confirmar", en: "To confirm" };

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
  es: "Es tu compromiso contigo. Tu líder, Dirección Comercial y Gerencia ven solo cuánto tiempo te comprometiste, el tiempo real de tu sesión del lunes, tus objetivos de la semana y cómo quedaron; nunca tu agenda, tus otros bloques, lo que escribes en «¿Qué pasó?» ni lo que anotas en tus cierres.",
  en: "It is your commitment to yourself. Your leader, the Commercial Director and Management see only how much time you committed, the real time of your Monday session, your objectives of the week and how they ended; never your agenda, your other blocks, what you write under \"What happened?\" or what you note in your closings.",
};
