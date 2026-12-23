// CORREO DE LA TARDE (owner, 2026-12-23: "mejorar correos que salen al final del día, pueden salir desde
// sales@indsolusa.com"). The email SOLU sends each person at the closing hour of a working day. It used to speak
// only of the commercial budget, in plain paragraphs, and only to people with a budget. Now it is the day's
// closing: what the person planned and closed, what the day moved, what is still open, where to start tomorrow
// and, for whoever has a budget, how it stands and what to attend to first.
//
// Pure rules, no database: when it is due, whether there is anything to tell, and how it reads (HTML that Outlook
// and a phone both show well, and a plain-text version). Every figure and every name is something SOLU already
// has on record; a section with nothing on record is left out. Nothing is told as a fault, and no meaning is
// carried by colour alone: each mark has its word.
import { isWorkingDay } from "./holidays";
import { CLOSE_AREAS, type DayTally, type MoveIn } from "./close-rules";
import { RADAR_TXT, usdMoney, type Priority } from "./sales-budget-rules";
import { clock, FAMILY, hm, type Family } from "./week-rules";

type Txt = { es: string; en: string };

/** Lines of each list inside the email; the rest stays one click away. */
export const DAY_MAIL_ROWS = 5;
/** Customers falling and companies with an opportunity: a shorter list. */
export const DAY_MAIL_SHORT = 4;
/** The people who stopped their own email are kept under this key (MarketSetting, versioned). */
export const DAY_MAIL_KEY = "dayMail";
/** Where the person sees the email on screen, sends it to themselves and stops it. */
export const DAY_MAIL_PATH = "/mi-dia/correo-tarde";

export type DayMailSettings = { off: string[] };
export function readDayMailSettings(v: unknown): DayMailSettings {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return { off: Array.isArray(o.off) ? [...new Set(o.off.filter((x): x is string => typeof x === "string" && x.length > 0))] : [] };
}

/** "17:00" → 1020. Anything that is not an hour reads as 17:00, the company's default. */
export function closeMinutes(closeTime: string | null | undefined): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(closeTime ?? "").trim());
  const v = m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? v : 17 * 60;
}

/** Is the email due now? Working days (Monday to Friday, no Colombian holidays) from the company's «Hora del
 *  cierre diario de gestión», company time (Bogotá). Returns the local date, so it goes out once per day. */
export function dayMailDue(now: Date, closeTime?: string | null): string | null {
  const local = new Date(now.getTime() - 5 * 3600e3);
  const day = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
  const minute = local.getUTCHours() * 60 + local.getUTCMinutes();
  return isWorkingDay(day) && minute >= closeMinutes(closeTime) ? day.toISOString().slice(0, 10) : null;
}

/** The next working day after a local date (YYYY-MM-DD). */
export function nextWorkDay(day: string): string {
  let d = new Date(`${day}T00:00:00Z`);
  do { d = new Date(d.getTime() + 864e5); } while (!isWorkingDay(d));
  return d.toISOString().slice(0, 10);
}

// ---------- What the email is made of ----------

/** «Mi cierre de hoy» as the screen shows it (the same reads: my-close.ts `dayClose`). */
export type MailClose = {
  date: string; working: boolean;
  closed: { at: string } | null;
  tally: DayTally;
  areas: { key: Family; blocks: number; minutes: number; facts: { text: string; href?: string }[] }[];
  other: { blocks: number; minutes: number };
  pending: { id: string; title: string; start: number | null; minutes: number; family: Family | null; href: string | null; code: string | null }[];
  risks: { key: string; title: string; detail: string; href: string | null }[];
  tomorrow: { date: string; moves: (MoveIn & { taskId?: string })[] };
  weekEnds: boolean;
};
/** The commercial budget's part (sales-insight.ts `InsightPayload`). `budgets` = budgets of the year the person has. */
export type MailBudget = {
  year: number; started: boolean; budgets: number;
  oc: { real: number; exp: number; pct: number | null } | null;
  fact: { real: number; exp: number; pct: number | null } | null;
  priorities: Priority[];
  falling: { accountId: string; company: string; evidence: Txt }[];
  open: { accountId: string; company: string; quotes: number; usd: number }[];
  tasks: { id: string; title: string; due: string | null; accountId: string | null }[];
  aiNote: "AI" | "RULES" | "AI_FAILED";
};
export type DayMailInput = { day: string; close: MailClose | null; budget: MailBudget | null };

/** To-dos due by the next working day that the email has not already named as a block. */
export function looseTasks(i: DayMailInput): MailBudget["tasks"] {
  const named = new Set<string>([...(i.close?.pending.map((p) => p.id) ?? []), ...(i.close?.tomorrow.moves.flatMap((m) => (m.taskId ? [m.taskId] : m.key.startsWith("task:") ? [m.key.slice(5)] : [])) ?? [])]);
  return (i.budget?.tasks ?? []).filter((t) => !named.has(t.id));
}

/** Nothing to tell: no block planned, no time told, nothing moved, nothing open, nothing for tomorrow and no budget.
 *  That day the person gets no email. */
export function dayMailEmpty(i: DayMailInput): boolean {
  const c = i.close;
  const day = !!c && (c.tally.planned > 0 || c.tally.real > 0 || c.tally.unplanned > 0 || c.areas.some((a) => a.facts.length > 0 || a.blocks > 0) || c.other.blocks > 0 || c.pending.length > 0 || c.risks.length > 0 || c.tomorrow.moves.length > 0);
  return !day && !(i.budget && i.budget.budgets > 0) && looseTasks(i).length === 0;
}

/** The day in one sentence, built only from the tally. */
export function leadSentence(c: MailClose | null, es: boolean): string {
  const t = (a: string, b: string) => (es ? a : b);
  if (!c) return t("Esto es lo que SOLU tiene registrado para ti al cierre de hoy.", "This is what SOLU has on record for you at today's close.");
  const T = c.tally;
  const time = T.real > 0 ? t(` y registraste ${hm(T.real)} de trabajo`, ` and told ${hm(T.real)} of work`) : "";
  if (T.planned > 0 && T.executed === T.planned) return t(`Cerraste ${T.planned === 1 ? "el bloque que planeaste" : `los ${T.planned} bloques que planeaste`} para hoy${time}.`, `You closed ${T.planned === 1 ? "the block you planned" : `all ${T.planned} blocks you planned`} for today${time}.`);
  if (T.planned > 0) return t(`Cerraste ${T.executed} de los ${T.planned} bloques que planeaste para hoy${time}.`, `You closed ${T.executed} of the ${T.planned} blocks you planned for today${time}.`);
  if (T.real > 0) return t(`Hoy registraste ${hm(T.real)} de trabajo, sin bloques planeados.`, `Today you told ${hm(T.real)} of work, with no blocks planned.`);
  return t("Hoy no tenías bloques planeados. Esto es lo que SOLU tiene registrado de tu día y lo que viene.", "You had no blocks planned today. This is what SOLU has on record for your day and what is coming.");
}

// ---------- How it reads ----------

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const INK = "#14212b", SOFT = "#55606e", LINE = "#dfe5ec", NAVY = "#0f4c75", BRAND = "#1463d6", PAPER = "#f3f5f8";
const FAM: Record<Family | "NONE", string> = { FUTURO: "#0e8f86", CONVERTIR: "#3f5fd0", CUMPLIR: "#b8458c", CAJA: "#a67c00", RECURSOS: "#5f6b7a", NONE: "#8a94a3" };
const TONE = { risk: "#c0392b", attn: "#b7791f" } as const;
const FONT = "font-family:'Segoe UI',Arial,Helvetica,sans-serif";

export type DayMailOut = { subject: string; preheader: string; text: string; html: string };

/** The closing email of one person, as text and as HTML. `url`: SOLU's address, null when the server does not know
 *  it (then names are plain text and there is no button). `from`: the mailbox it goes out from, told in the foot. */
export function dayMail(i: DayMailInput, person: { name: string; lang: string }, o: { url: string | null; from?: string | null }): DayMailOut {
  const es = person.lang !== "EN";
  const t = (a: string, b: string) => (es ? a : b);
  const link = (path: string) => (o.url ? `${o.url}${path}` : null);
  const a = (path: string | null | undefined, label: string, style = `color:${BRAND};text-decoration:none`) => { const h = path ? link(path) : null; return h ? `<a href="${esc(h)}" style="${style}">${esc(label)}</a>` : esc(label); };
  const dateFmt = (d: string, long: boolean) => new Intl.DateTimeFormat(es ? "es-CO" : "en-US", long ? { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" } : { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
  const famShort = (f: Family | null) => (f ? (es ? FAMILY[f].short.es : FAMILY[f].short.en) : t("Sin familia", "No family"));
  const pl = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  /** "2 bloques cerrados · 1 h 30": only the part there is something of. */
  const worked = (blocks: number, minutes: number) => [blocks > 0 ? t(pl(blocks, "bloque cerrado", "bloques cerrados"), pl(blocks, "block closed", "blocks closed")) : "", minutes > 0 ? hm(minutes) : ""].filter(Boolean).join(" · ");
  const c = i.close, b = i.budget && i.budget.budgets > 0 ? i.budget : null;
  const T = c?.tally ?? null;

  const text: string[] = [], html: string[] = [];
  /** One full-width row of the letter. */
  const row = (inner: string, pad = "0 24px") => html.push(`<tr><td style="padding:${pad};${FONT};font-size:14px;line-height:1.45;color:${INK}">${inner}</td></tr>`);
  const head = (s: string, note?: string) => {
    text.push("", s.toUpperCase(), ...(note ? [note] : []));
    row(`<div style="font-size:12px;line-height:16px;letter-spacing:.06em;text-transform:uppercase;font-weight:700;color:${NAVY};border-top:1px solid ${LINE};padding-top:18px">${esc(s)}</div>${note ? `<div style="font-size:13px;color:${SOFT};padding-top:3px">${esc(note)}</div>` : ""}`, "20px 24px 8px");
  };
  /** A line with its mark on the left: an hour, or a word (never colour alone). */
  const item = (x: { mark: string; color: string; strong?: boolean; title: string; href?: string | null; detail?: string | null; more?: string[] }) => {
    text.push(`- ${x.mark ? `[${x.mark}] ` : ""}${x.title}${x.detail ? `. ${x.detail}` : ""}`, ...(x.more ?? []).map((m) => `    ${m}`), ...(x.href && link(x.href) ? [`    ${link(x.href)}`] : []));
    row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>`
      + `<td width="4" style="width:4px;background:${x.color};font-size:0;line-height:0">&nbsp;</td>`
      + `<td width="74" valign="top" style="width:74px;padding:7px 6px 7px 10px;${FONT};font-size:12px;line-height:18px;color:${x.strong ? x.color : SOFT};font-weight:${x.strong ? 700 : 400}">${esc(x.mark)}</td>`
      + `<td valign="top" style="padding:6px 0 7px 4px;${FONT};font-size:14px;line-height:1.4;color:${INK}"><b>${a(x.href, x.title, `color:${INK};text-decoration:none`)}</b>`
      + `${x.detail ? `<br><span style="font-size:13px;color:${SOFT}">${esc(x.detail)}</span>` : ""}${(x.more ?? []).map((m) => `<br><span style="font-size:13px;color:${SOFT}">${esc(m)}</span>`).join("")}</td>`
      + `</tr></table>`, "0 24px 6px");
  };
  const para = (plain: string, rich = esc(plain), soft = false) => { text.push(plain); row(`<div style="${soft ? `font-size:13px;color:${SOFT}` : ""}">${rich}</div>`, "0 24px 8px"); };
  const moreLine = (rest: number, path: string, label: string) => { if (rest <= 0) return; const s = t(`y ${rest} más`, `and ${rest} more`); text.push(`  ${s}${link(path) ? `: ${link(path)}` : ""}`); row(`<div style="font-size:13px;color:${SOFT}">${esc(s)}${link(path) ? `: ${a(path, label)}` : ""}</div>`, "0 24px 8px"); };
  const button = (path: string, label: string) => {
    const h = link(path);
    if (!h) return;
    text.push(`${label}: ${h}`);
    row(`<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:separate"><tr><td bgcolor="${BRAND}" style="background:${BRAND};border-radius:6px"><a href="${esc(h)}" style="display:inline-block;padding:11px 22px;${FONT};font-size:14px;line-height:18px;font-weight:700;color:#ffffff;text-decoration:none">${esc(label)}</a></td></tr></table>`, "6px 24px 4px");
  };

  // ---------- The day ----------
  const lead = leadSentence(c, es);
  const hello = t(`Hola, ${person.name}.`, `Hello, ${person.name}.`);
  text.push(hello, lead);
  row(`<div style="font-size:16px;line-height:1.4"><b>${esc(hello)}</b> ${esc(lead)}</div>`, "20px 24px 4px");

  if (T && (T.planned > 0 || T.real > 0 || T.unplanned > 0)) {
    const tiles: [string, string, string][] = [
      [t("Planeado", "Planned"), String(T.planned), T.planned === 1 ? t("bloque", "block") : t("bloques", "blocks")],
      [t("Ejecutado", "Done"), String(T.executed), T.unneeded > 0 ? t(`${T.unneeded} no fue necesario`, `${T.unneeded} not needed`) : T.executed === 1 ? t("bloque", "block") : t("bloques", "blocks")],
      [t("Reprogramado", "Rescheduled"), String(T.moved), T.moved === 1 ? t("bloque", "block") : t("bloques", "blocks")],
      [t("Tiempo utilizado", "Time used"), hm(T.real), T.plannedMin > 0 ? t(`de ${hm(T.plannedMin)} planeadas`, `of ${hm(T.plannedMin)} planned`) : ""],
    ];
    text.push(tiles.map(([l, v, s]) => `${l}: ${v}${s ? ` ${s}` : ""}`).join(" · "));
    const cell = ([l, v, s]: [string, string, string]) => `<td width="50%" valign="top" style="width:50%;padding:10px 12px;border:1px solid ${LINE};background:#fafbfc;${FONT}"><div style="font-size:11px;line-height:14px;letter-spacing:.05em;text-transform:uppercase;color:${SOFT}">${esc(l)}</div><div style="font-size:22px;line-height:28px;font-weight:700;color:${INK}">${esc(v)}</div><div style="font-size:12px;line-height:16px;color:${SOFT}">${s ? esc(s) : "&nbsp;"}</div></td>`;
    row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${cell(tiles[0])}${cell(tiles[1])}</tr><tr>${cell(tiles[2])}${cell(tiles[3])}</tr></table>`, "12px 24px 6px");
    if (T.unplanned > 0) para(t(`Además hiciste ${pl(T.unplanned, "trabajo no planeado", "trabajos no planeados")}: también ${T.unplanned === 1 ? "cuenta" : "cuentan"} en el tiempo utilizado.`, `You also did ${pl(T.unplanned, "piece", "pieces")} of work that was not planned: ${T.unplanned === 1 ? "it counts" : "they count"} in the time used too.`), undefined, true);
  }
  if (c?.closed) {
    const hour = new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Bogota" }).format(new Date(c.closed.at));
    para(t(`Ya cerraste tu día a las ${hour}.`, `You already closed your day at ${hour}.`), `${esc(t(`Ya cerraste tu día a las ${hour}.`, `You already closed your day at ${hour}.`))} ${a("/mi-dia#cierre", t("Abrir «Mi cierre de hoy»", "Open “My closing today”"))}`);
  } else if (c && c.working && T && (T.planned > 0 || T.real > 0 || T.unplanned > 0)) {
    button("/mi-dia#cierre", t("Abrir «Mi cierre de hoy»", "Open “My closing today”"));
    para(t("Allí cierras el día en un clic y, si quieres, le cuentas a SOLU lo que todavía no sabe.", "There you close the day in one click and, if you wish, tell SOLU what it does not know yet."), undefined, true);
  }
  if (c?.weekEnds) para(t("Hoy termina tu semana de trabajo.", "Your working week ends today."), `${esc(t("Hoy termina tu semana de trabajo:", "Your working week ends today:"))} ${a(`/mi-plan/cierre?w=${c.date}`, t("ver el cierre de la semana", "see the closing of the week"))}`);

  // ---------- What the day moved ----------
  const moved = c ? CLOSE_AREAS.map((ar) => ({ ar, x: c.areas.find((y) => y.key === ar.key) })).filter((r) => r.x && (r.x.facts.length > 0 || r.x.blocks > 0 || r.x.minutes > 0)) : [];
  if (c && (moved.length || c.other.blocks > 0 || c.other.minutes > 0)) {
    head(t("Lo que movió tu día", "What your day moved"));
    for (const { ar, x } of moved) {
      const name = es ? ar.name.es : ar.name.en;
      const sub = worked(x!.blocks, x!.minutes);
      text.push(`${name}${sub ? ` (${sub})` : ""}`, ...x!.facts.map((f) => `  - ${f.text}`));
      row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr><td width="4" style="width:4px;background:${FAM[ar.key]};font-size:0;line-height:0">&nbsp;</td><td style="padding:6px 0 7px 12px;${FONT};font-size:14px;line-height:1.45;color:${INK}"><b>${esc(name)}</b>${sub ? ` <span style="font-size:12px;color:${SOFT}">· ${esc(sub)}</span>` : ""}${x!.facts.map((f) => `<br>${a(f.href, f.text, `color:${INK};text-decoration:${f.href && o.url ? "underline" : "none"}`)}`).join("")}</td></tr></table>`, "0 24px 6px");
    }
    if (c.other.blocks > 0 || c.other.minutes > 0) para(t(`Recursos y otros: ${worked(c.other.blocks, c.other.minutes)}.`, `Resources and other: ${worked(c.other.blocks, c.other.minutes)}.`), undefined, true);
  }

  // ---------- What is still open from today ----------
  if (c && c.pending.length + c.risks.length > 0) {
    head(t("Quedó abierto de hoy", "Still open from today"), c.pending.length ? t("En «Mi cierre de hoy» puedes pasarlos a mañana o finalizarlos con su resultado.", "In “My closing today” you can move them to tomorrow or finish them with their result.") : undefined);
    for (const p of c.pending.slice(0, DAY_MAIL_ROWS)) item({ mark: p.start != null ? clock(p.start) : t("sin hora", "no hour"), color: FAM[p.family ?? "NONE"], title: p.title, href: p.href, detail: [famShort(p.family), p.code, hm(p.minutes)].filter(Boolean).join(" · ") });
    moreLine(c.pending.length - DAY_MAIL_ROWS, "/mi-dia#cierre", t("Abrir «Mi cierre de hoy»", "Open “My closing today”"));
    for (const r of c.risks) item({ mark: t("Riesgo", "Risk"), color: TONE.risk, strong: true, title: r.title, href: r.href, detail: r.detail });
  }

  // ---------- Tomorrow ----------
  const next = c?.tomorrow.date ?? nextWorkDay(i.day);
  const gap = Math.round((new Date(`${next}T00:00:00Z`).getTime() - new Date(`${i.day}T00:00:00Z`).getTime()) / 864e5);
  const nextName = gap === 1 ? t("Mañana", "Tomorrow") : t("Tu próximo día hábil", "Your next working day");
  const moves = c?.tomorrow.moves ?? [];
  const tasks = looseTasks(i);
  if (moves.length + tasks.length > 0) {
    head(`${nextName} · ${dateFmt(next, false)}`, moves.length ? t("Por dónde empezar: lo que ya está en tu agenda y lo que SOLU sugiere mover primero.", "Where to start: what is already in your plan and what SOLU suggests moving first.") : undefined);
    for (const m of moves.slice(0, DAY_MAIL_ROWS)) {
      const mark = m.kind === "block" ? (m.start != null ? clock(m.start) : t("sin hora", "no hour")) : m.tone === "risk" ? t("Riesgo", "Risk") : m.tone === "attn" ? t("Atención", "Attention") : famShort(m.family);
      item({ mark, color: m.kind === "sug" && m.tone !== "info" ? TONE[m.tone] : FAM[m.family ?? "NONE"], strong: m.kind === "sug" && m.tone !== "info", title: m.title, href: m.href, detail: m.kind === "block" ? [famShort(m.family), t("ya está en tu agenda", "already in your plan")].join(" · ") : m.detail || null });
    }
    if (tasks.length) {
      const label = t(`Pendientes con fecha hasta ${gap === 1 ? "mañana" : "ese día"}`, `To-dos due through ${gap === 1 ? "tomorrow" : "that day"}`);
      text.push(`${label}:`);
      row(`<div style="font-size:13px;color:${SOFT};padding-top:4px">${esc(label)}</div>`, "0 24px 4px");
      for (const x of tasks.slice(0, DAY_MAIL_ROWS)) item({ mark: x.due ? x.due.slice(8, 10) + "/" + x.due.slice(5, 7) : t("sin fecha", "no date"), color: FAM.NONE, title: x.title });
      moreLine(tasks.length - DAY_MAIL_ROWS, "/tasks", t("Abrir Pendientes", "Open To-dos"));
    }
  }

  // ---------- The commercial budget ----------
  if (b) {
    head(t(`Tu presupuesto ${b.year}`, `Your ${b.year} budget`));
    if (b.oc && b.fact) {
      const meter = (label: string, x: { real: number; exp: number; pct: number | null }) => {
        const said = t(`${usdMoney(x.real)} de ${usdMoney(x.exp)} esperados a hoy${x.pct != null ? ` (${x.pct} %)` : ""}`, `${usdMoney(x.real)} of ${usdMoney(x.exp)} expected by today${x.pct != null ? ` (${x.pct} %)` : ""}`);
        text.push(`- ${label}: ${said}.`);
        const w = Math.max(0, Math.min(100, Math.round(x.pct ?? 0)));
        const bar = x.pct == null ? "" : `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-top:5px"><tr>${w > 0 ? `<td width="${w}%" style="width:${w}%;height:8px;background:${BRAND};font-size:0;line-height:0">&nbsp;</td>` : ""}${w < 100 ? `<td width="${100 - w}%" style="width:${100 - w}%;height:8px;background:#e3e9f0;font-size:0;line-height:0">&nbsp;</td>` : ""}</tr></table>`;
        row(`<div><b>${esc(label)}:</b> ${esc(said)}.</div>${bar}`, "0 24px 10px");
      };
      meter(t("Órdenes de compra", "Purchase orders"), b.oc);
      meter(t("Facturación", "Invoicing"), b.fact);
    } else para(t(`El año ${b.year} todavía no empieza: el cumplimiento aparece desde enero.`, `The year ${b.year} has not started yet: achievement shows from January.`));

    head(t(`Prioridades para ${gap === 1 ? "mañana" : "tu próximo día hábil"}`, `Priorities for ${gap === 1 ? "tomorrow" : "your next working day"}`));
    if (!b.priorities.length) para(t("SOLU no detecta nada que atender con sus reglas.", "SOLU detects nothing to attend to with its rules."));
    b.priorities.forEach((x, k) => {
      const title = es ? RADAR_TXT[x.kind].title.es : RADAR_TXT[x.kind].title.en, ev = es ? x.evidence.es : x.evidence.en;
      const path = `/comercial/presupuesto/${x.accountId}?y=${b.year}`;
      const ai = x.byAi ? t("Sugerencia de IA", "AI suggestion") : null;
      text.push(`${k + 1}. ${x.company} · ${title}${ai ? ` (${ai})` : ""}`, `   ${ev}`, ...(x.why ? [`   ${x.why}`] : []), `   ${t("Qué hacer", "What to do")}: ${x.action}`, `   ${t("Lo que no se sabe", "What is not known")}: ${x.uncertainty}`, ...(link(path) ? [`   ${link(path)}`] : []));
      row(`<div><b>${k + 1}. ${a(path, x.company)} · ${esc(title)}</b>${ai ? ` <span style="font-size:11px;color:${SOFT};border:1px solid ${LINE};padding:1px 5px">${esc(ai)}</span>` : ""}<br>${esc(ev)}${x.why ? `<br>${esc(x.why)}` : ""}<br><b>${esc(t("Qué hacer", "What to do"))}:</b> ${esc(x.action)}<br><span style="font-size:13px;color:${SOFT}">${esc(t("Lo que no se sabe", "What is not known"))}: ${esc(x.uncertainty)}</span></div>`, "0 24px 12px");
    });
    if (b.priorities.length) {
      const path = `/comercial/presupuesto/cumplimiento?y=${b.year}#prioridades`, say = t("Para convertir una prioridad en un pendiente con responsable y fecha, ábrela en Cumplimiento y radar.", "To turn a priority into a to-do with an owner and a date, open it in Achievement and radar.");
      text.push(`   ${say}`, ...(link(path) ? [`   ${link(path)}`] : []));
      row(`<div style="font-size:13px;color:${SOFT}">${esc(say)}${link(path) ? ` ${a(path, t("Abrir Cumplimiento y radar", "Open Achievement and radar"))}` : ""}</div>`, "0 24px 8px");
    }

    if (b.falling.length) {
      head(t("Clientes que caen", "Customers falling"));
      for (const x of b.falling.slice(0, DAY_MAIL_SHORT)) { const ev = es ? x.evidence.es : x.evidence.en; text.push(`- ${x.company}: ${ev}`); row(`<div><b>${a(`/accounts/${x.accountId}/estadisticas`, x.company)}</b>: ${esc(ev)}</div>`, "0 24px 8px"); }
      moreLine(b.falling.length - DAY_MAIL_SHORT, `/comercial/presupuesto/cumplimiento?y=${b.year}#radar`, t("Abrir el radar", "Open the radar"));
    }
    if (b.open.length) {
      head(t("Empresas con oportunidad", "Companies with an opportunity"), t("Cotizaciones presentadas que el cliente todavía no decide.", "Quotes presented that the customer has not decided yet."));
      // A quote without a value on record is counted, never shown as "$0".
      for (const x of b.open.slice(0, DAY_MAIL_SHORT)) { const s = t(pl(x.quotes, "cotización", "cotizaciones"), pl(x.quotes, "quote", "quotes")) + (x.usd > 0 ? t(` por ${usdMoney(x.usd)}`, ` worth ${usdMoney(x.usd)}`) : ""); text.push(`- ${x.company}: ${s}`); row(`<div><b>${a(`/accounts/${x.accountId}`, x.company)}</b>: ${esc(s)}</div>`, "0 24px 8px"); }
      moreLine(b.open.length - DAY_MAIL_SHORT, "/cotizaciones", t("Abrir Cotizaciones", "Open Quotes"));
    }
  }

  // ---------- The foot ----------
  const foot = [
    t("Todo sale de lo registrado en SOLU; lo que no está registrado no aparece. Si algo ya cambió, actualízalo en SOLU y el próximo correo sale al día.", "Everything comes from what is recorded in SOLU; what is not recorded does not show. If something already changed, update it in SOLU and the next email is up to date."),
    ...(b && b.priorities.length ? [b.aiNote === "AI" ? t("El orden y la redacción de las prioridades los propuso la IA a partir de las cifras de SOLU; no agrega datos.", "The order and wording of the priorities were proposed by the AI from SOLU's figures; it adds no data.") : t("Las prioridades salen de reglas fijas, sin IA.", "The priorities come from fixed rules, no AI.")] : []),
    t(`Este correo es interno y solo lo recibes tú${o.from ? `; sale desde ${o.from}` : ""}.`, `This email is internal and only you receive it${o.from ? `; it goes out from ${o.from}` : ""}.`),
  ];
  const stop = t("Para verlo en pantalla o dejar de recibirlo, escribe «Correo de la tarde» en la barra de búsqueda de SOLU.", "To see it on screen or stop receiving it, type “Evening email” in SOLU's search bar.");
  text.push("", ...foot, stop, ...(link(DAY_MAIL_PATH) ? [link(DAY_MAIL_PATH)!] : []));
  html.push(`<tr><td style="padding:22px 24px 22px;${FONT};font-size:12px;line-height:1.5;color:${SOFT}"><div style="border-top:1px solid ${LINE};padding-top:14px">${foot.map(esc).join("<br>")}<br>${esc(stop)}${link(DAY_MAIL_PATH) ? ` ${a(DAY_MAIL_PATH, t("Abrir Correo de la tarde", "Open Evening email"))}` : ""}</div></td></tr>`);

  const steps = moves.length + tasks.length;
  const subject = `${t("SOLU: tu cierre de hoy", "SOLU: your closing today")}${T && T.planned > 0 ? t(` · ${T.executed} de ${pl(T.planned, "bloque", "bloques")}`, ` · ${T.executed} of ${pl(T.planned, "block", "blocks")}`) : ""}${steps ? t(` · ${pl(steps, "paso", "pasos")} para ${gap === 1 ? "mañana" : "tu próximo día hábil"}`, ` · ${pl(steps, "step", "steps")} for ${gap === 1 ? "tomorrow" : "your next working day"}`) : ""}`;
  const title = t("Tu cierre de hoy", "Your closing today");
  const doc = `<!doctype html><html lang="${es ? "es" : "en"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title></head>`
    + `<body style="margin:0;padding:0;background:${PAPER}">`
    + `<div style="display:none;max-height:0;overflow:hidden;font-size:1px;line-height:1px;color:${PAPER}">${esc(lead)}</div>`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:${PAPER}"><tr><td align="center" style="padding:16px 8px">`
    + `<table role="presentation" width="640" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;max-width:640px;background:#ffffff;border:1px solid ${LINE}">`
    + `<tr><td bgcolor="${NAVY}" style="background:${NAVY};padding:18px 24px;${FONT};color:#ffffff"><div style="font-size:12px;line-height:16px;letter-spacing:.1em;font-weight:700;color:#cfe0ee">SOLU USA</div><div style="font-size:22px;line-height:28px;font-weight:700;color:#ffffff">${esc(title)}</div><div style="font-size:13px;line-height:18px;color:#cfe0ee">${esc(dateFmt(i.day, true))}</div></td></tr>`
    + html.join("")
    + `</table></td></tr></table></body></html>`;
  return { subject, preheader: lead, text: [`${title} · ${dateFmt(i.day, true)}`, "", ...text].join("\n"), html: doc };
}
