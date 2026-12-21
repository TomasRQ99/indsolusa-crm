// MI PANORAMA (owner, 2026-12-18): "que el programa nos saque una evaluación, un resumen, de qué tengo yo como
// negociador, qué pendientes tengo, qué cuidados tengo que tener en varios aspectos: las solicitudes, las
// cotizaciones, las órdenes de compra, la cartera, los cupos y también mis tareas y proyectos… al negociador le
// debería hablar todos los días y al jefe una vez a la semana… siempre hay que pensar en futuro: lo que pasó pasó,
// pero tenemos que mirar el futuro".
//
// Pure rules, no database: how an area gets its colour, what goes first, when the emails are due and how they read.
// Every line is something SOLU already has on record; nothing here invents a figure. What is behind is never told
// as a fault: it is told as the next thing to do.
import { isWorkingDay } from "./holidays";

/** How far ahead the panorama looks. */
export const PAN_HORIZON = 7;
/** The emails go out from this hour, company time (Bogotá), on working days. */
export const PAN_HOUR = 7;
/** Part of a credit limit in use from which the panorama asks to take care. */
export const PAN_CREDIT_PCT = 80;
/** Days without any movement after which a Need or a presented quote with no next step asks for care. */
export const PAN_QUIET_DAYS = 7;
/** Days an order may wait for its purchase, or a supplier order for its confirmation, before the panorama says so. */
export const PAN_WAIT_DAYS = 3;
/** Lines of «Por dónde empezar». */
export const PAN_FIRST = 5;
/** Lines of each list inside an email; the rest stays one click away. */
export const PAN_MAIL_ROWS = 6;
export const PAN_KEY = "panoramaMail";

export type PanTone = "risk" | "attn" | "info";
export type PanLight = "ok" | "attn" | "risk";
/** `in` = days from today to the date the line names: 0 today, 3 in three days, -2 two days ago, null with no date. */
export type PanItem = { key: string; tone: PanTone; in: number | null; code: string; who: string; text: string; href: string };
export const PAN_AREAS = ["needs", "quotes", "orders", "cash", "credit", "tasks", "projects"] as const;
export type PanAreaKey = (typeof PAN_AREAS)[number];
export type PanArea = { key: PanAreaKey; title: string; light: PanLight; verdict: string; have: string[]; coming: PanItem[]; care: PanItem[]; all: { label: string; href: string } };
export type Panorama = {
  personId: string; person: string; day: string; dayText: string;
  areas: PanArea[];
  first: (PanItem & { area: string })[];
  counts: Record<PanLight, number>;
  /** nothing on record in any area: no email is sent */
  empty: boolean;
  /** the person works with «Modo prueba» on, so sample and test records are part of it */
  testData: boolean;
};

/** `roundBy` / `roundAt`: who last changed the two switches for the whole team, and when (a person turning their own email off does not count). */
export type PanSettings = { daily: boolean; weekly: boolean; off: string[]; roundBy: string | null; roundAt: string | null };
/** Both emails start off: Gerencia turns them on after seeing the screen (owner, 2026-12-21). */
export const DEFAULT_PAN_SETTINGS: PanSettings = { daily: false, weekly: false, off: [], roundBy: null, roundAt: null };
export function readPanSettings(v: unknown): PanSettings {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return {
    daily: typeof o.daily === "boolean" ? o.daily : DEFAULT_PAN_SETTINGS.daily,
    weekly: typeof o.weekly === "boolean" ? o.weekly : DEFAULT_PAN_SETTINGS.weekly,
    off: Array.isArray(o.off) ? [...new Set(o.off.filter((x): x is string => typeof x === "string" && x.length > 0))] : [],
    roundBy: typeof o.roundBy === "string" && o.roundBy.trim() ? o.roundBy.trim() : null,
    roundAt: typeof o.roundAt === "string" && !Number.isNaN(Date.parse(o.roundAt)) ? o.roundAt : null,
  };
}

/** One colour per area, over everything it lists (what is coming and what to take care of): red when something puts
 *  a result at risk, amber when something needs care, green otherwise. Lines that only inform never change the colour. */
export const lightOf = (items: PanItem[]): PanLight => (items.some((x) => x.tone === "risk") ? "risk" : items.some((x) => x.tone === "attn") ? "attn" : "ok");

const RANK: Record<PanTone, number> = { risk: 0, attn: 1, info: 2 };
/** Nearest date first; what has waited longest comes before everything; a line without a date goes last. */
export const byDate = (a: PanItem, b: PanItem) => (a.in ?? 1e9) - (b.in ?? 1e9) || a.who.localeCompare(b.who) || a.key.localeCompare(b.key);
/** «Qué cuidar»: what is at risk, then what needs care, then what only informs; inside each, by date. */
export const byCare = (a: PanItem, b: PanItem) => RANK[a.tone] - RANK[b.tone] || byDate(a, b);

/** The area in one line: the evaluation. */
export function verdictOf(care: PanItem[], coming: PanItem[], any: boolean, es: boolean): string {
  const all = [...care, ...coming];
  const risk = all.filter((x) => x.tone === "risk").length, attn = all.filter((x) => x.tone === "attn").length, n = coming.length;
  if (risk) return es ? `${risk} en riesgo${attn ? ` y ${attn} por cuidar` : ""}` : `${risk} at risk${attn ? ` and ${attn} to take care of` : ""}`;
  if (attn) return es ? `${attn} por cuidar` : `${attn} to take care of`;
  if (n) return es ? `al día; ${n === 1 ? "1 fecha viene" : `${n} fechas vienen`} en los próximos ${PAN_HORIZON} días` : `on track; ${n === 1 ? "1 date is" : `${n} dates are`} coming in the next ${PAN_HORIZON} days`;
  return any ? (es ? "al día" : "on track") : es ? "nada abierto" : "nothing open";
}

/** The verdict in two or three words, for the table that puts several people side by side. */
export function shortVerdict(a: Pick<PanArea, "have" | "care" | "coming">, es: boolean): string {
  const all = [...a.care, ...a.coming];
  const risk = all.filter((x) => x.tone === "risk").length, attn = all.filter((x) => x.tone === "attn").length;
  if (risk) return es ? `${risk} en riesgo` : `${risk} at risk`;
  if (attn) return es ? `${attn} por cuidar` : `${attn} need care`;
  return a.have.length || all.length ? (es ? "al día" : "on track") : es ? "nada abierto" : "nothing open";
}

/** The people a leader accompanies, in the order the week's conversation needs: whoever has something at risk first,
 *  then whoever has more to take care of; a person with nothing on record goes last. */
export const byNeed = (a: Pick<Panorama, "counts" | "empty" | "person">, b: Pick<Panorama, "counts" | "empty" | "person">) =>
  Number(a.empty) - Number(b.empty) || b.counts.risk - a.counts.risk || b.counts.attn - a.counts.attn || a.person.localeCompare(b.person, "es");

/** «Por dónde empezar»: what is at risk, then what needs care, then what comes soonest. */
export function firstSteps(areas: PanArea[], max = PAN_FIRST): (PanItem & { area: string })[] {
  const all = areas.flatMap((a) => [...a.care, ...a.coming].map((x) => ({ ...x, area: a.title })));
  const care = all.filter((x) => x.tone !== "info").sort(byCare);
  const coming = areas.flatMap((a) => a.coming.filter((x) => x.tone === "info").map((x) => ({ ...x, area: a.title }))).sort(byDate);
  return [...care, ...coming].slice(0, max);
}

/** "hoy", "mañana", "en 3 días", "hace 2 días". */
export function whenText(n: number | null, es: boolean): string {
  if (n == null) return "";
  if (n === 0) return es ? "hoy" : "today";
  if (n === 1) return es ? "mañana" : "tomorrow";
  if (n === -1) return es ? "ayer" : "yesterday";
  return n > 0 ? (es ? `en ${n} días` : `in ${n} days`) : es ? `hace ${-n} días` : `${-n} days ago`;
}

/** The evaluation in one sentence: how many of the seven areas are fine, need care or have something at risk. */
export function evaluation(counts: Record<PanLight, number>, es: boolean): string {
  const total = counts.ok + counts.attn + counts.risk;
  const parts = [
    es ? `${counts.ok} de ${total} frentes al día` : `${counts.ok} of ${total} areas on track`,
    ...(counts.attn ? [es ? `${counts.attn} por cuidar` : `${counts.attn} to take care of`] : []),
    ...(counts.risk ? [es ? `${counts.risk} con algo en riesgo` : `${counts.risk} with something at risk`] : []),
  ];
  return parts.join(" · ");
}

/** Is the email round due at this moment? Working days (no weekends, no Colombian holidays) from 7 in the morning,
 *  company time. `weekly` is true on the first working day of the week: that day the leaders get theirs too.
 *  Returns the local date, so the round runs once per day. */
export function panoramaDue(now: Date): { day: string; weekly: boolean } | null {
  const local = new Date(now.getTime() - 5 * 3600e3);
  const day = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
  if (!isWorkingDay(day) || local.getUTCHours() < PAN_HOUR) return null;
  let first = true;
  for (let d = new Date(day.getTime() - 864e5); d.getUTCDay() !== 0; d = new Date(d.getTime() - 864e5)) if (isWorkingDay(d)) first = false;
  return { day: day.toISOString().slice(0, 10), weekly: first };
}

// ---------- The emails ----------

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const DOT: Record<PanLight, string> = { ok: "#1a7f4b", attn: "#b7791f", risk: "#c0392b" };
const MARK: Record<PanLight, [string, string]> = { ok: ["[al día]", "[on track]"], attn: ["[cuidar]", "[care]"], risk: ["[riesgo]", "[risk]"] };

function writer(url: string | null, es: boolean) {
  const o = { text: [] as string[], html: [] as string[] };
  const link = (path: string) => (url ? `${url}${path}` : null);
  const a = (path: string, label: string) => { const h = link(path); return h ? `<a href="${esc(h)}" style="color:#1463d6">${esc(label)}</a>` : esc(label); };
  const p = (plain: string) => { o.text.push(plain); o.html.push(`<p style="margin:0 0 8px">${esc(plain)}</p>`); };
  const h2 = (s: string) => { o.text.push("", s.toUpperCase()); o.html.push(`<h2 style="margin:22px 0 8px;font-size:15px;color:#0f3d5c">${esc(s)}</h2>`); };
  const h3 = (s: string, light: PanLight) => { o.text.push("", `${MARK[light][es ? 0 : 1]} ${s}`); o.html.push(`<h3 style="margin:16px 0 4px;font-size:14px"><span style="color:${DOT[light]}">&#9679;</span> ${esc(s)}</h3>`); };
  const small = (s: string) => { o.text.push(s); o.html.push(`<p style="margin:6px 0 4px;color:#555;font-size:12px">${esc(s)}</p>`); };
  const item = (x: PanItem, n?: number, area?: string) => {
    const lead = [x.who, x.code].filter(Boolean).join(" · ");
    const when = x.in != null ? ` (${whenText(x.in, es)})` : "";
    o.text.push(`${n ? `${n}. ` : "- "}${area ? `${area}: ` : ""}${lead ? `${lead}. ` : ""}${x.text}${when}`);
    o.html.push(`<p style="margin:0 0 6px;padding-left:10px;border-left:3px solid ${x.tone === "risk" ? DOT.risk : x.tone === "attn" ? DOT.attn : "#c9d3dc"}">${n ? `<b>${n}.</b> ` : ""}${area ? `<span style="color:#555">${esc(area)}:</span> ` : ""}${lead ? `<b>${a(x.href, lead)}</b>. ` : ""}${esc(x.text)}${when ? `<span style="color:#555">${esc(when)}</span>` : ""}</p>`);
  };
  /** The first lines of a list; the rest is counted and left one click away. */
  const list = (rows: PanItem[], more: { label: string; href: string }) => {
    rows.slice(0, PAN_MAIL_ROWS).forEach((x) => item(x));
    const rest = rows.length - PAN_MAIL_ROWS;
    if (rest > 0) { const s = es ? `y ${rest} más` : `and ${rest} more`; const h = link(more.href); o.text.push(`  ${s}${h ? `: ${h}` : ""}`); o.html.push(`<p style="margin:0 0 6px;padding-left:13px;color:#555">${esc(s)}${h ? `: ${a(more.href, more.label)}` : ""}</p>`); }
  };
  return { o, link, a, p, h2, h3, small, item, list };
}
type W = ReturnType<typeof writer>;
const wrap = (html: string[]) => `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;line-height:1.45;color:#14212b;max-width:720px">${html.join("")}</div>`;

/** The lights of the seven areas in one block: the evaluation. */
function lights(w: W, p: Panorama, es: boolean) {
  w.p(evaluation(p.counts, es));
  for (const a of p.areas) {
    w.o.text.push(`${MARK[a.light][es ? 0 : 1]} ${a.title}: ${a.verdict}`);
    w.o.html.push(`<p style="margin:0 0 4px"><span style="color:${DOT[a.light]}">&#9679;</span> <b>${esc(a.title)}:</b> ${esc(a.verdict)}</p>`);
  }
}
const steps = (w: W, p: Panorama) => p.first.forEach((x, k) => w.item(x, k + 1, x.area));

function areasInFull(w: W, p: Panorama, es: boolean) {
  const t = (a: string, b: string) => (es ? a : b);
  for (const a of p.areas) {
    if (!a.have.length && !a.coming.length && !a.care.length) continue;
    w.h3(a.title, a.light);
    if (a.coming.length) { w.small(t(`Lo que viene (próximos ${PAN_HORIZON} días)`, `What is coming (next ${PAN_HORIZON} days)`)); w.list(a.coming, a.all); }
    if (a.care.length) { w.small(t("Qué cuidar", "What to take care of")); w.list(a.care, a.all); }
    if (a.have.length) w.small(`${t("Lo que hay", "What there is")}: ${a.have.join(" · ")}`);
  }
}

const tally = (p: Panorama, es: boolean) => {
  const care = p.areas.reduce((s, a) => s + [...a.care, ...a.coming].filter((x) => x.tone !== "info").length, 0), coming = p.areas.reduce((s, a) => s + a.coming.length, 0);
  return es ? `${care} por cuidar, ${coming} ${coming === 1 ? "fecha que viene" : "fechas que vienen"}` : `${care} to take care of, ${coming} ${coming === 1 ? "date coming" : "dates coming"}`;
};

/** The negotiator's own email (every working day), or the one they share by hand with their leader.
 *  `leaders`: who gets it every week; null when the weekly email is turned off. */
export function panoramaMail(p: Panorama, o: { toName: string; lang: string; url: string | null; sharedBy?: string | null; leaders: string[] | null }) {
  const es = o.lang !== "EN";
  const t = (a: string, b: string) => (es ? a : b);
  const w = writer(o.url, es);
  const path = `/mi-dia/panorama${o.sharedBy ? `?de=${p.personId}` : ""}`;
  w.p(t(`Hola, ${o.toName}.`, `Hello, ${o.toName}.`));
  w.p(o.sharedBy
    ? t(`${o.sharedBy} te comparte su panorama: lo que viene en los próximos ${PAN_HORIZON} días y lo que conviene cuidar, con lo que SOLU tiene registrado hoy, ${p.dayText}.`, `${o.sharedBy} shares their outlook with you: what is coming in the next ${PAN_HORIZON} days and what is worth taking care of, from what SOLU has on record today, ${p.dayText}.`)
    : t(`Este es tu panorama: lo que viene en los próximos ${PAN_HORIZON} días y lo que conviene cuidar, con lo que SOLU tiene registrado hoy, ${p.dayText}.`, `This is your outlook: what is coming in the next ${PAN_HORIZON} days and what is worth taking care of, from what SOLU has on record today, ${p.dayText}.`));
  w.h2(t("Evaluación: cómo está cada frente para lo que viene", "Evaluation: how each area stands for what is coming")); lights(w, p, es);
  if (p.first.length) { w.h2(t("Por dónde empezar", "Where to start")); steps(w, p); }
  w.h2(t("Frente por frente", "Area by area")); areasInFull(w, p, es);
  const open = w.link(path);
  const foot = [
    t("Todo sale de lo registrado en SOLU; lo que no está registrado no aparece. Si algo ya cambió, actualízalo en SOLU y el próximo panorama sale al día.", "Everything comes from what is recorded in SOLU; what is not recorded does not show. If something already changed, update it in SOLU and the next outlook is up to date."),
    ...(p.testData ? [t("Incluye información de prueba porque el Modo prueba está encendido en Mi perfil.", "It includes test information because Test mode is on in My profile.")] : []),
    ...(o.sharedBy || o.leaders == null ? [] : [o.leaders.length ? t(`Cada semana lo recibe también: ${o.leaders.join(", ")}.`, `Every week it also goes to: ${o.leaders.join(", ")}.`) : t("Nadie más lo recibe: SOLU no tiene un líder registrado para ti.", "Nobody else receives it: SOLU has no leader on record for you.")]),
    ...(o.sharedBy ? [] : [t("Para dejar de recibir este correo: MI DÍA → Mi panorama → «Dejar de recibirlo por correo».", "To stop this email: MY DAY → My outlook → “Stop receiving it by email”.")]),
  ];
  w.o.text.push("", ...foot, ...(open ? [open] : []));
  w.o.html.push(`<p style="margin-top:20px;color:#555;font-size:12px">${foot.map(esc).join("<br>")}${open ? `<br>${w.a(path, o.sharedBy ? t(`Abrir el panorama de ${p.person} en SOLU`, `Open ${p.person}'s outlook in SOLU`) : t("Abrir Mi panorama en SOLU", "Open My outlook in SOLU"))}` : ""}</p>`);
  const subject = o.sharedBy ? t(`SOLU: ${o.sharedBy} te comparte su panorama (${tally(p, true)})`, `SOLU: ${o.sharedBy} shares their outlook (${tally(p, false)})`) : t(`SOLU: tu panorama de hoy (${tally(p, true)})`, `SOLU: your outlook today (${tally(p, false)})`);
  return { subject, text: w.o.text.join("\n"), html: wrap(w.o.html) };
}

/** The leader's weekly email: each person they accompany, with their lights, where to start and what is at risk. */
export function teamMail(list: Panorama[], o: { toName: string; lang: string; url: string | null }) {
  const es = o.lang !== "EN";
  const t = (a: string, b: string) => (es ? a : b);
  const w = writer(o.url, es);
  w.p(t(`Hola, ${o.toName}.`, `Hello, ${o.toName}.`));
  w.p(list.length === 1
    ? t(`Este es el panorama de ${list[0].person} para la semana que empieza: lo que viene y lo que conviene cuidar. Sirve para la conversación de la semana, no para revisar lo que ya pasó.`, `This is ${list[0].person}'s outlook for the week that starts: what is coming and what is worth taking care of. It is for this week's conversation, not for going over what already happened.`)
    : t(`Este es el panorama de las ${list.length} personas que acompañas, para la semana que empieza: lo que viene y lo que conviene cuidar. Sirve para la conversación de la semana, no para revisar lo que ya pasó.`, `This is the outlook of the ${list.length} people you accompany, for the week that starts: what is coming and what is worth taking care of. It is for this week's conversation, not for going over what already happened.`));
  for (const p of list) {
    w.h2(p.person); lights(w, p, es);
    if (p.first.length) { w.small(t(`Para conversar con ${p.person} esta semana`, `To talk about with ${p.person} this week`)); steps(w, p); }
    const path = `/mi-dia/panorama?de=${p.personId}`, open = w.link(path);
    if (open) { w.o.text.push(open); w.o.html.push(`<p style="margin:6px 0 0">${w.a(path, t(`Abrir el panorama completo de ${p.person}`, `Open ${p.person}'s full outlook`))}</p>`); }
  }
  const foot = t("Todo sale de lo registrado en SOLU. Cada persona recibe el suyo cada día hábil. Quién acompaña a quién se define en EQUIPO → Claridad de roles.", "Everything comes from what is recorded in SOLU. Each person gets their own every working day. Who accompanies whom is set in TEAM → Role clarity.");
  w.o.text.push("", foot); w.o.html.push(`<p style="margin-top:20px;color:#555;font-size:12px">${esc(foot)}</p>`);
  const risk = list.filter((p) => p.counts.risk > 0).length;
  const subject = list.length === 1
    ? t(`SOLU: panorama semanal de ${list[0].person}`, `SOLU: ${list[0].person}'s weekly outlook`)
    : t(`SOLU: panorama semanal de tu equipo (${list.length} personas${risk ? `, ${risk} con algo en riesgo` : ""})`, `SOLU: your team's weekly outlook (${list.length} people${risk ? `, ${risk} with something at risk` : ""})`);
  return { subject, text: w.o.text.join("\n"), html: wrap(w.o.html) };
}
