// INFORME SEMANAL DE MI EQUIPO (Email 2): how it reads. Pure, no database.
//
// `personView` turns one person's report into the words and figures to show — the SAME ones in the email, on the
// page in SOLU and for the person themselves, so the three can never disagree. `teamReportMail` draws the email:
// the team in one minute, then one section per person in alphabetical order (HTML that Outlook and a phone both
// show well, and a plain-text version; no attachment, no meaning carried by colour alone: each mark has its word).
//
// Nothing here sets a person beside another: each one reads against their own average and their own goal.
import { OUTCOME, versusAvg, type OutcomeKey } from "./close-rules";
import { RESULT, UNCONFIRMED, tallyText } from "./monday-rules";
import { whenText } from "./panorama-rules";
import { ROLE_LABEL } from "./permissions";
import { FAMILIES, FAMILY, hm } from "./week-rules";
import { MAIL_C as C, MAIL_CAPTION as CAPTION, MAIL_FONT as FONT, MAIL_LABEL as LABEL, MAIL_SMALL as SMALL, dayShort, mailEsc as esc, outcomeCell, outcomeRows, weekSpan, type WeekMailOut } from "./week-mail-rules";
import {
  REPORT, WEEK_REPORT_NAME, WEEK_REPORT_PATH, aiQuestionsFor, awayAll, firstName, partsFor, personReportPath, putName, reportFacts, ruleQuestions, ruleSuggestions, strengthOf, teamOpening,
  type Lang2, type PersonReport, type TeamPersonReport,
} from "./week-report-rules";

type Chip = "ok" | "attn" | "risk" | "plain";
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
const monthName = (period: string, es: boolean) => new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { month: "long", timeZone: "UTC" }).format(new Date(`${period}-01T00:00:00Z`));
/** The company day (Bogotá) of a moment, as «2027-01-25», and its hour as «07:00». */
const bogotaDay = (at: string) => new Date(new Date(at).getTime() - 5 * 3600e3).toISOString().slice(0, 10);
const bogotaHour = (at: string) => new Date(new Date(at).getTime() - 5 * 3600e3).toISOString().slice(11, 16);
const dayLong = (d: string, es: boolean) => new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

// ---------- One person, in words ----------

export type ResultRow = { key: OutcomeKey; name: string; week: string; tone: "up" | "down" | null; toneWord: string | null; avg: string | null; target: string | null; soFar: string | null };
export type PersonView = {
  name: string; first: string; role: string;
  /** «lleva 3 semanas en SOLU», while the person has too little history of their own */
  newcomer: string | null;
  chips: { kind: Chip; text: string }[];
  /** away every working day: the only thing told · some days away: a plain fact */
  away: string | null; awayNote: string | null;
  goalsLine: string;
  goals: { text: string; state: string; chip: Chip; progress: string; carried: boolean }[];
  sessionLine: string;
  results: { note: string; month: string | null; hasAvg: boolean; rows: ResultRow[] } | null;
  trend: { weeks: number; lines: { key: OutcomeKey; name: string; values: string; moved: boolean }[] };
  risk: { items: { tone: "risk" | "attn"; word: string; lead: string; text: string; when: string; href: string | null }[]; none: string };
  planned: { rows: { name: string; time: string; share: string }[]; total: string } | null;
  strength: string | null; noStrength: string;
  suggestions: {
    /** ai: suggestions written by the AI and verified · rules: SOLU's fixed rules · none: nothing is suggested */
    mode: "ai" | "rules" | "none"; note: string;
    ai: { title: string; shows: string; cause: string; action: string; check: string; cites: string }[];
    rules: { said: string; ask: string }[];
  };
  questions: { text: string; ai: boolean }[]; questionsNote: string;
};

/** Everything shown about one person's week, in the reader's language. */
export function personView(r: PersonReport, lang: Lang2): PersonView {
  const es = lang !== "EN", i = r.input, first = firstName(r.name);
  const t = (a: string, b: string) => (es ? a : b);
  const gone = awayAll(i);
  const role = (ROLE_LABEL as Record<string, { es: string; en: string }>)[i.role];

  const chips: PersonView["chips"] = [];
  if (gone) chips.push({ kind: "plain", text: t("Fuera toda la semana", "Away all week") });
  else {
    chips.push(i.closedAt ? { kind: "ok", text: t(`Cerró la semana el ${dayShort(bogotaDay(i.closedAt), true)}`, `Closed the week on ${dayShort(bogotaDay(i.closedAt), false)}`) } : { kind: "plain", text: t("No ha cerrado la semana", "Has not closed the week") });
    if (i.session.committed == null && i.session.state !== "off") chips.push({ kind: "plain", text: i.session.paused ? t("Compromiso en pausa", "Commitment paused") : t("Sin compromiso definido", "No commitment set") });
  }

  const s = i.session, c = s.committed != null ? hm(s.committed) : "";
  const sessionLine = s.state === "off" ? t("La semana no tuvo un día hábil para su sesión.", "The week had no working day for their session.")
    : s.committed == null ? (s.paused ? t("Compromiso en pausa.", "Commitment paused.") : t("Sin compromiso definido.", "No commitment set."))
    : s.real > 0 ? t(`${c} comprometidos · ${hm(s.real)} reales`, `${c} committed · ${hm(s.real)} real`)
    : s.held ? t(`${c} comprometidos · cerró la sesión sin anotar tiempo real`, `${c} committed · closed the session with no real time noted`)
    : t(`${c} comprometidos · sin tiempo real registrado`, `${c} committed · no real time on record`);

  const keys = outcomeRows(i), hasAvg = i.avg != null, tg = i.targets && keys.some((k) => i.targets!.rows[k]) ? i.targets : null;
  const month = tg ? monthName(tg.month, es) : null;
  const up = t("arriba", "above"), down = t("abajo", "below");
  const rows: ResultRow[] = keys.map((k) => {
    const v = versusAvg(i.outcomes[k], i.avg ? i.avg[k] : null), m = tg?.rows[k];
    const tone = v === "up" ? ("up" as const) : v === "down" ? ("down" as const) : null;
    return { key: k, name: es ? OUTCOME[k].name.es : OUTCOME[k].name.en, week: outcomeCell(k, i.outcomes[k]), tone, toneWord: tone ? (tone === "up" ? up : down) : null, avg: i.avg ? outcomeCell(k, i.avg[k], true) : null, target: m ? outcomeCell(k, m.target) : null, soFar: m ? t(`lleva ${outcomeCell(k, m.actual)}`, `${outcomeCell(k, m.actual)} so far`) : null };
  });
  const resultsNote = hasAvg
    ? t(`Frente a su propio promedio de ${i.weeksBack === 1 ? "la semana anterior" : `las ${i.weeksBack} semanas anteriores`}${month ? ` y a su meta de ${month}` : ""}.`, `Against their own average of the ${i.weeksBack === 1 ? "week before" : `${i.weeksBack} weeks before`}${month ? ` and their goal for ${month}` : ""}.`)
    : t(`Todavía sin promedio propio: no tiene semanas anteriores en SOLU${month ? `. La meta es la de ${month}` : ""}.`, `No average of their own yet: no earlier weeks in SOLU${month ? `. The goal is the one for ${month}` : ""}.`);

  const n = i.trend.weeks.length;
  const trendLines = n >= 3 ? keys.filter((k) => (i.trend.rows[k] ?? []).length === n && i.trend.rows[k].some((x) => x > 0)).map((k) => ({ key: k, name: es ? OUTCOME[k].name.es : OUTCOME[k].name.en, values: i.trend.rows[k].map((x) => outcomeCell(k, x)).join(" · "), moved: versusAvg(i.outcomes[k], i.avg ? i.avg[k] : null) === "up" || versusAvg(i.outcomes[k], i.avg ? i.avg[k] : null) === "down" })) : [];

  const strength = strengthOf(i, es);
  const state = r.ai.state, facts = reportFacts(i), labelOf = new Map(facts.map((f) => [f.id, es ? f.label.es : f.label.en]));
  const dropped = r.ai.dropped > 0 ? t(` SOLU descartó ${r.ai.dropped} ${plural(r.ai.dropped, "texto", "textos")} de la IA que no pudo verificar contra los hechos.`, ` SOLU discarded ${r.ai.dropped} ${plural(r.ai.dropped, "text", "texts")} of the AI that it could not verify against the facts.`) : "";
  const fromRules = t("Esto viene de las reglas fijas de SOLU, sin IA.", "This comes from SOLU's fixed rules, with no AI.");
  const ai = state === "AI" ? r.ai.recs.flatMap((rec) => { const p = partsFor(rec, lang); return p ? [{ rec, p }] : []; }) : [];
  const rules = ["RULES", "FAILED", "OFF", "PREVIEW"].includes(state) || (state === "AI" && !ai.length) ? ruleSuggestions(i, es) : [];
  const absentNote = i.awayDays > 0 && !gone ? t(" La IA no recibe las ausencias: tenlo en cuenta al leerla.", " The AI does not receive absences: keep it in mind when reading it.") : "";
  const suggestions: PersonView["suggestions"] = gone ? { mode: "none", note: "", ai: [], rules: [] }
    : state === "FEW" ? { mode: "none", ai: [], rules: [], note: t(`Todavía no hay datos suficientes. SOLU sugiere algo sobre una persona cuando tiene al menos ${REPORT.minWeeks} semanas de registros suyos.`, `There is not enough data yet. SOLU suggests something about a person once it has at least ${REPORT.minWeeks} weeks of their own records.`) }
    : state === "AWAY" ? { mode: "none", ai: [], rules: [], note: t("Estuvo fuera la mayor parte de la semana: SOLU no sugiere nada sobre una semana tan corta.", "They were away most of the week: SOLU suggests nothing about so short a week.") }
    : ai.length ? {
      mode: "ai", rules: [],
      note: t("La IA redacta; las cifras son de SOLU. Cada sugerencia cita los hechos que usa, y SOLU verificó cada cifra.", "The AI writes; the figures are SOLU's. Each suggestion cites the facts it uses, and SOLU verified every figure.") + dropped + absentNote,
      ai: ai.map(({ rec, p }, k) => ({
        title: t(`Sugerencia de IA${ai.length > 1 ? ` · ${k + 1} de ${ai.length}` : ""}`, `AI suggestion${ai.length > 1 ? ` · ${k + 1} of ${ai.length}` : ""}`),
        shows: putName(p.shows, first), cause: putName(p.cause, first), action: putName(p.action, first), check: putName(p.check, first),
        cites: rec.facts.map((id) => labelOf.get(id) ?? id).join(" · "),
      })),
    } : {
      mode: "rules", ai: [], rules,
      note: (state === "FAILED" ? t("La IA no respondió esta vez. ", "The AI did not answer this time. ")
        : state === "OFF" ? t("La IA está apagada. ", "The AI is off. ")
        : state === "PREVIEW" ? t("Vista previa: la IA prepara sus sugerencias la madrugada del envío. ", "Preview: the AI prepares its suggestions in the early morning of the send. ")
        : r.ai.dropped > 0 ? t(`La IA propuso ${r.ai.dropped} ${plural(r.ai.dropped, "texto", "textos")} que SOLU no pudo verificar contra los hechos, y se ${plural(r.ai.dropped, "descartó", "descartaron")}. `, `The AI proposed ${r.ai.dropped} ${plural(r.ai.dropped, "text", "texts")} that SOLU could not verify against the facts, and ${plural(r.ai.dropped, "it was", "they were")} discarded. `)
        : t("La IA no encontró una sugerencia que los hechos sustenten. ", "The AI found no suggestion the facts support. "))
        + (rules.length ? fromRules : t("Las reglas fijas de SOLU tampoco encontraron algo que señalar esta semana.", "SOLU's fixed rules found nothing to point out this week either.")),
    };

  const fromAi = gone || state === "FEW" || state === "AWAY" ? [] : aiQuestionsFor(r.ai, lang).map((q) => putName(q, first));
  const fromRule = gone ? [] : ruleQuestions(i, es);
  const questions = fromAi.length >= REPORT.minQuestions
    ? fromAi.slice(0, REPORT.questions).map((text) => ({ text, ai: true }))
    : [...fromAi.map((text) => ({ text, ai: true })), ...fromRule.map((text) => ({ text, ai: false }))].slice(0, REPORT.questions);
  const allAi = questions.length > 0 && questions.every((q) => q.ai), noneAi = questions.every((q) => !q.ai);

  return {
    name: r.name, first, role: role ? (es ? role.es : role.en) : "",
    newcomer: i.weeksBack < REPORT.minWeeks ? (i.weeksBack === 0 ? t("es su primera semana con registros en SOLU", "this is their first week on record in SOLU") : t(`lleva ${i.weeksBack + 1} semanas en SOLU`, `${i.weeksBack + 1} weeks in SOLU`)) : null,
    chips,
    away: gone ? t("Estuvo fuera toda la semana, con ausencia aprobada. No hay hechos de la semana que contar.", "They were away the whole week, with an approved absence. There are no facts of the week to tell.") : null,
    awayNote: !gone && i.awayDays > 0 ? t(`Tuvo ${i.awayDays} ${plural(i.awayDays, "día", "días")} de ausencia aprobada esta semana.`, `They had ${i.awayDays} ${plural(i.awayDays, "day", "days")} of approved absence this week.`) : null,
    goalsLine: i.goals.length ? tallyText(i.goals.map((g) => g.result), es) : t("Sin objetivos esta semana.", "No objectives this week."),
    goals: i.goals.map((g) => ({ text: g.text, state: g.result ? (es ? RESULT[g.result].name.es : RESULT[g.result].name.en) : es ? UNCONFIRMED.es : UNCONFIRMED.en, chip: g.result === "MET" ? ("ok" as const) : ("plain" as const), progress: t(`Avance ${g.total} de ${g.target}`, `Progress ${g.total} of ${g.target}`), carried: g.carried })),
    sessionLine,
    results: rows.length ? { note: resultsNote, month, hasAvg, rows } : null,
    trend: { weeks: n, lines: trendLines },
    risk: {
      none: t("Nada en riesgo registrado.", "Nothing at risk on record."),
      items: i.risk.map((x) => ({ tone: x.tone, word: x.tone === "risk" ? t("Riesgo", "Risk") : t("Atención", "Attention"), lead: x.lead, text: es ? x.text.es : x.text.en, when: x.in != null ? whenText(x.in, es) : "", href: x.href })),
    },
    planned: i.planned.total > 0 ? { total: hm(i.planned.total), rows: FAMILIES.filter((f) => i.planned.byFamily[f] > 0).map((f) => ({ name: es ? FAMILY[f].name.es : FAMILY[f].name.en, time: hm(i.planned.byFamily[f]), share: `${pct(i.planned.byFamily[f], i.planned.total)} %` })) } : null,
    strength: strength?.text ?? null,
    noStrength: t("Esta semana SOLU no tiene un hecho claro para reconocer. Puede haberlo fuera de lo registrado.", "This week SOLU has no clear fact to recognise. There may be one outside what is recorded."),
    suggestions,
    questions,
    questionsNote: !questions.length ? "" : allAi ? t("Sugerencia de IA.", "AI suggestion.") : noneAi ? t("De reglas fijas de SOLU, sin IA.", "From SOLU's fixed rules, with no AI.") : t("Las marcadas «IA» son sugerencia de IA; las demás vienen de reglas fijas de SOLU.", "Those marked “AI” are an AI suggestion; the rest come from SOLU's fixed rules."),
  };
}

// ---------- Follow-up ----------

/** What the reader and the person agreed the last time they talked, from EQUIPO: only conversations between the two. */
export type FollowUp = {
  last: { kind: Txt2; heldOn: string } | null;
  commitments: { what: string; owner: string; due: string; status: string; closedOn: string | null }[];
  /** a conversation already scheduled between the two */
  next: { id: string; on: string } | null;
};
type Txt2 = { es: string; en: string };

export function followLines(f: FollowUp | null | undefined, today: string, es: boolean): string[] {
  const t = (a: string, b: string) => (es ? a : b), out: string[] = [];
  if (!f || !f.last) out.push(t("Sin conversaciones registradas entre ustedes todavía.", "No conversations on record between you two yet."));
  else {
    out.push(t(`Última conversación: ${f.last.kind.es.toLowerCase()}, el ${dayLong(f.last.heldOn, true)}.`, `Last conversation: ${f.last.kind.en.toLowerCase()}, on ${dayLong(f.last.heldOn, false)}.`));
    if (!f.commitments.length) out.push(t("No quedó ningún compromiso registrado en esa conversación.", "No commitment was recorded in that conversation."));
    for (const c of f.commitments) {
      const since = c.status === "DONE" ? t(`Desde entonces: se cumplió${c.closedOn ? ` el ${dayShort(c.closedOn, true)}` : ""}.`, `Since then: it was done${c.closedOn ? ` on ${dayShort(c.closedOn, false)}` : ""}.`)
        : c.status === "DROPPED" ? t("Desde entonces: se descartó.", "Since then: it was dropped.")
        : c.due < today ? t(`Vencía el ${dayShort(c.due, true)}; sigue abierto.`, `It was due on ${dayShort(c.due, false)}; it is still open.`)
        : t(`Vence el ${dayShort(c.due, true)}; sigue abierto.`, `It is due on ${dayShort(c.due, false)}; it is still open.`);
      out.push(t(`Se acordó: «${c.what}» (${c.owner}). ${since}`, `Agreed: “${c.what}” (${c.owner}). ${since}`));
    }
  }
  if (f?.next) out.push(t(`Próxima conversación programada: ${dayLong(f.next.on, true)}.`, `Next conversation scheduled: ${dayLong(f.next.on, false)}.`));
  return out;
}

// ---------- The email ----------

export type TeamMailPerson = TeamPersonReport & { follow: FollowUp | null };
export type TeamMailInput = {
  /** the Monday of the week reported */ week: string;
  /** all: Gerencia, everyone who works in SOLU · leader: the people the reader accompanies */ scope: "all" | "leader";
  people: TeamMailPerson[];
  /** looked at on screen before it went out: the figures are the ones of this moment, and nothing is kept */ preview?: boolean;
  /** people of the reader whose report could not be built this time: named, so nobody is left out in silence */ missing?: string[];
};

/** What is kept of an email of this kind when it is sent (WeekMailSend.data): who was in it and what each
 *  follow-up said. The reports themselves are kept once per person (WeekReport), not per recipient. */
export type FrozenTeamMail = { v: 1; lang: string; week: string; scope: "all" | "leader"; people: { id: string; follow: FollowUp | null }[] };
export const freezeTeamMail = (i: TeamMailInput, lang: string): FrozenTeamMail => ({ v: 1, lang, week: i.week, scope: i.scope, people: i.people.map((p) => ({ id: p.id, follow: p.follow })) });
export function readFrozenTeamMail(v: unknown): FrozenTeamMail | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (o.v !== 1 || typeof o.week !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(o.week) || !Array.isArray(o.people)) return null;
  const people = o.people.filter((p): p is { id: string; follow: FollowUp | null } => !!p && typeof p === "object" && typeof (p as { id?: unknown }).id === "string").map((p) => ({ id: p.id, follow: p.follow ?? null }));
  return { v: 1, lang: o.lang === "EN" ? "EN" : "ES", week: o.week, scope: o.scope === "all" ? "all" : "leader", people };
}

/** The team's report as an email. `url`: SOLU's address, null when the server does not know it (then there is no
 *  button). `from`: the mailbox it goes out from. `today`: the company day it is told. */
export function teamReportMail(i: TeamMailInput, reader: { name: string; lang: string }, o: { url: string | null; from?: string | null; today: string }): WeekMailOut {
  const lang: Lang2 = reader.lang === "EN" ? "EN" : "ES", es = lang === "ES";
  const t = (a: string, b: string) => (es ? a : b);
  const link = (path: string | null | undefined) => (o.url && path ? `${o.url}${path}` : null);
  const a = (path: string | null | undefined, label: string, style = `color:${C.brand}`) => { const h = link(path); return h ? `<a href="${esc(h)}" style="${style}">${esc(label)}</a>` : esc(label); };
  const first = firstName(reader.name);
  const span = weekSpan(i.week, es);
  const people = [...i.people].sort((x, y) => x.name.localeCompare(y.name, "es", { sensitivity: "base" }) || x.id.localeCompare(y.id));
  const count = people.length;

  const text: string[] = [], html: string[] = [];
  const row = (inner: string, pad = "0 24px 8px") => html.push(`<tr><td style="padding:${pad};${FONT};font-size:14px;line-height:20px;color:${C.ink}">${inner}</td></tr>`);
  const head = (s: string, note?: string) => {
    text.push("", s.toUpperCase(), ...(note ? [note] : []));
    row(`<div style="border-top:1px solid ${C.line};padding-top:20px;${LABEL}">${esc(s)}</div>${note ? `<div style="${SMALL};padding-top:4px">${esc(note)}</div>` : ""}`, "20px 24px 10px");
  };
  const sub = (s: string) => { text.push("", `${s}:`); row(`<div style="${LABEL}">${esc(s)}</div>`, "10px 24px 6px"); };
  const para = (plain: string, rich = esc(plain), style = "") => { text.push(plain); row(`<div style="${style}">${rich}</div>`); };
  const small = (plain: string, rich = esc(plain)) => para(plain, rich, SMALL);
  const caption = (plain: string, rich = esc(plain)) => para(plain, rich, CAPTION);
  const CHIP: Record<Exclude<Chip, "plain">, [string, string]> = { ok: [C.ok, C.okSoft], attn: [C.attn, C.attnSoft], risk: [C.risk, C.riskSoft] };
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
  type Cell = { v: string; under?: string | null; tone?: "up" | "down" | null };
  const table = (heads: { label: string; width: number }[], rows: { name: string; cells: Cell[] }[]) => {
    const th = (h: { label: string; width: number }, k: number) => `<th scope="col" align="${k ? "right" : "left"}" width="${h.width}%" style="width:${h.width}%;padding:0 0 8px ${k ? 8 : 0}px;border-bottom:1px solid ${C.lineS};${FONT};${LABEL};text-align:${k ? "right" : "left"}">${esc(h.label)}</th>`;
    const td = (c: Cell) => `<td align="right" valign="top" style="padding:8px 0 8px 8px;border-bottom:1px solid ${C.line};${FONT};font-size:14px;line-height:20px;color:${C.ink};text-align:right;white-space:nowrap">${esc(c.v)}${c.under ? `<br><span style="font-size:12px;line-height:16px;font-weight:${c.tone ? 700 : 400};color:${c.tone === "up" ? C.ok : c.tone === "down" ? C.attn : C.ink3}">${esc(c.under)}</span>` : ""}</td>`;
    row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${heads.map(th).join("")}</tr>${rows.map((r) => `<tr><th scope="row" align="left" valign="top" style="padding:8px 0;border-bottom:1px solid ${C.line};${FONT};font-size:14px;line-height:20px;font-weight:400;color:${C.ink};text-align:left">${esc(r.name)}</th>${r.cells.map(td).join("")}</tr>`).join("")}</table>`);
  };
  const widths = (hasAvg: boolean, hasTarget: boolean) => [hasAvg && hasTarget ? 30 : hasAvg || hasTarget ? 40 : 60, hasAvg && hasTarget ? 21 : hasAvg || hasTarget ? 28 : 40, hasTarget ? 21 : 32, hasAvg ? 28 : 32];
  const line = (label: string, value: string) => { text.push(`${label}: ${value}`); row(`<div><b>${esc(label)}:</b> ${esc(value)}</div>`, "0 24px 6px"); };

  // ---------- What this is ----------
  const lead = i.scope === "all"
    ? t(`${first}, este es el informe de ${count === 1 ? "la persona que trabaja" : `las ${count} personas que trabajan`} en SOLU. Sirve para preparar la conversación con cada una: los hechos de su semana, algo para reconocer, sugerencias y preguntas.`, `${first}, this is the report on ${count === 1 ? "the person who works" : `the ${count} people who work`} in SOLU. It is for preparing the conversation with each one: the facts of their week, something to recognise, suggestions and questions.`)
    : t(`${first}, este es el informe de ${count === 1 ? "la persona que acompañas" : `las ${count} personas que acompañas`}. Sirve para preparar la conversación con cada una: los hechos de su semana, algo para reconocer, sugerencias y preguntas.`, `${first}, this is the report on ${count === 1 ? "the person you accompany" : `the ${count} people you accompany`}. It is for preparing the conversation with each one: the facts of their week, something to recognise, suggestions and questions.`);
  text.push(lead);
  row(`<div style="font-size:16px;line-height:24px">${esc(lead)}</div>`, "24px 24px 8px");
  small(t("Las cifras las calcula SOLU. La IA solo redacta sugerencias a partir de esas cifras, y cada sugerencia cita los hechos que usa. Tú evalúas; este informe ayuda a preparar la conversación.", "SOLU calculates the figures. The AI only writes suggestions from those figures, and each suggestion cites the facts it uses. You evaluate; this report helps prepare the conversation."));
  if (i.preview) small(t("Vista previa: todavía no se ha enviado, así que las cifras son las de este momento y nada queda guardado.", "Preview: it has not been sent yet, so the figures are the ones of this moment and nothing is kept."));
  if (i.missing?.length) {
    const who = new Intl.ListFormat(es ? "es" : "en", { style: "long", type: "conjunction" }).format(i.missing);
    small(t(`SOLU no pudo preparar esta vez el informe de ${who}. No aparece abajo; ábrelo en SOLU.`, `SOLU could not prepare the report on ${who} this time. It is not below; open it in SOLU.`));
  }
  buttons([{ path: `${WEEK_REPORT_PATH}?w=${i.week}`, label: t("Abrir el informe en SOLU", "Open the report in SOLU"), main: true }]);

  // ---------- The team in one minute ----------
  const op = teamOpening(people, es);
  head(t("El equipo en un minuto", "The team in one minute"));
  if (op.keys.length) {
    const hasAvg = op.avg != null, tg = op.targets && op.keys.some((k) => op.targets!.rows[k]) ? op.targets : null;
    const month = tg ? monthName(tg.month, es) : "";
    small(hasAvg
      ? t(`Resultados del equipo frente a la suma del promedio propio de cada persona (hasta 8 semanas)${tg ? ` y a la suma de sus metas de ${month}` : ""}.${op.withAvg < op.people ? ` ${op.withAvg} de ${op.people} personas ya tienen promedio.` : ""}`, `The team's results against the sum of each person's own average (up to 8 weeks)${tg ? ` and the sum of their goals for ${month}` : ""}.${op.withAvg < op.people ? ` ${op.withAvg} of ${op.people} people have an average yet.` : ""}`)
      : t(`Resultados del equipo${tg ? ` frente a la suma de sus metas de ${month}` : ""}. Todavía nadie tiene semanas anteriores para promediar.`, `The team's results${tg ? ` against the sum of their goals for ${month}` : ""}. Nobody has earlier weeks to average yet.`));
    const w = widths(hasAvg, !!tg), up = t("arriba", "above"), down = t("abajo", "below");
    const rows = op.keys.map((k) => {
      const v = versusAvg(op.outcomes[k], op.avg ? op.avg[k] : null), m = tg?.rows[k];
      const tone = v === "up" ? ("up" as const) : v === "down" ? ("down" as const) : null;
      const name = es ? OUTCOME[k].name.es : OUTCOME[k].name.en;
      text.push(`- ${name}: ${outcomeCell(k, op.outcomes[k])}${tone ? ` (${tone === "up" ? up : down})` : ""}${op.avg ? t(` · promedio ${outcomeCell(k, op.avg[k], true)}`, ` · average ${outcomeCell(k, op.avg[k], true)}`) : ""}${m ? t(` · meta de ${month} ${outcomeCell(k, m.target)}, llevan ${outcomeCell(k, m.actual)}`, ` · goal for ${month} ${outcomeCell(k, m.target)}, ${outcomeCell(k, m.actual)} so far`) : ""}`);
      return { name, cells: [{ v: outcomeCell(k, op.outcomes[k]), under: tone ? (tone === "up" ? up : down) : null, tone }, ...(hasAvg ? [{ v: outcomeCell(k, op.avg![k], true) }] : []), ...(tg ? [m ? { v: outcomeCell(k, m.target), under: t(`llevan ${outcomeCell(k, m.actual)}`, `${outcomeCell(k, m.actual)} so far`) } : { v: "—" }] : [])] };
    });
    table([{ label: t("Resultado", "Result"), width: w[0] }, { label: t("Esta semana", "This week"), width: w[1] }, ...(hasAvg ? [{ label: t("Promedio", "Average"), width: w[2] }] : []), ...(tg ? [{ label: t(`Meta de ${month}`, `Goal for ${month}`), width: w[3] }] : [])], rows);
  } else small(t("El equipo no tiene resultados registrados esta semana.", "The team has no results on record this week."));

  sub(t("Para reconocer", "To recognise"));
  if (!op.recognise.length) small(t("Esta semana SOLU no tiene un hecho claro para reconocer.", "This week SOLU has no clear fact to recognise."));
  for (const x of op.recognise) { text.push(`- ${x.name}: ${x.text}`); row(`<div>${chip("ok", t("Reconocer", "Recognise"))} <b>${a(personReportPath(x.id, i.week), x.name)}</b></div><div style="padding-top:4px">${esc(x.text)}</div>`, "0 24px 12px"); }

  sub(t("Necesita tu atención", "Needs your attention"));
  if (!op.attention.length) small(t("Nada en riesgo registrado en el equipo.", "Nothing at risk on record in the team."));
  for (const x of op.attention) {
    const say = `${x.lead ? `${x.lead}. ` : ""}${x.text}`;
    text.push(`- ${x.name}: ${say}`);
    row(`<div>${chip("attn", t("Atención", "Attention"))} <b>${a(personReportPath(x.id, i.week), x.name)}</b></div><div style="padding-top:4px">${x.lead ? `<b>${a(x.href, x.lead)}</b>. ` : ""}${esc(x.text)}</div>`, "0 24px 12px");
  }

  sub(t("Cierre y compromiso", "Closing and commitment"));
  const listed = (xs: string[]) => new Intl.ListFormat(es ? "es" : "en", { style: "long", type: "conjunction" }).format(xs);
  para(op.notClosed.length ? t(`No ${op.notClosed.length === 1 ? "ha" : "han"} cerrado la semana: ${listed(op.notClosed)}.`, `${op.notClosed.length === 1 ? "Has" : "Have"} not closed the week: ${listed(op.notClosed)}.`) : t("Todas las personas cerraron la semana.", "Everyone closed the week."));
  para(op.noCommit.length ? t(`Sin compromiso definido para el lunes: ${listed(op.noCommit)}.`, `No commitment set for Monday: ${listed(op.noCommit)}.`) : t("Todas las personas tienen su compromiso del lunes definido.", "Everyone has their Monday commitment set."));
  if (op.away.length) para(t(`Fuera toda la semana, con ausencia aprobada: ${listed(op.away)}.`, `Away all week, with an approved absence: ${listed(op.away)}.`));

  // ---------- One section per person, in alphabetical order ----------
  for (const p of people) {
    const v = personView(p.report, lang), full = personReportPath(p.id, i.week);
    text.push("", "=".repeat(40), `${v.name}${v.role ? ` · ${v.role}` : ""}${v.newcomer ? ` · ${v.newcomer}` : ""}`, v.chips.map((c) => `[${c.text}]`).join(" "));
    html.push(`<tr><td style="padding:28px 24px 10px;${FONT}"><div style="border-top:2px solid ${C.ink};padding-top:18px"><div style="font-size:20px;line-height:26px;font-weight:700;color:${C.ink}">${esc(v.name)}</div><div style="${SMALL}">${esc([v.role, v.newcomer].filter(Boolean).join(" · "))}</div><div style="padding-top:8px">${v.chips.map((c) => chip(c.kind, c.text)).join(" ")}</div></div></td></tr>`);
    if (v.away) {
      para(v.away);
    } else {
      sub(t("Hechos", "Facts"));
      line(t("Objetivos", "Objectives"), v.goalsLine);
      line(t("Sesión del lunes", "Monday session"), v.sessionLine);
      if (v.awayNote) small(v.awayNote);
      if (v.results) {
        const hasT = v.results.rows.some((r) => r.target), w = widths(v.results.hasAvg, hasT);
        small(v.results.note);
        for (const r of v.results.rows) text.push(`- ${r.name}: ${r.week}${r.toneWord ? ` (${r.toneWord})` : ""}${r.avg ? t(` · su promedio ${r.avg}`, ` · their average ${r.avg}`) : ""}${r.target ? t(` · meta de ${v.results.month} ${r.target}, ${r.soFar}`, ` · goal for ${v.results.month} ${r.target}, ${r.soFar}`) : ""}`);
        table([{ label: t("Resultado", "Result"), width: w[0] }, { label: t("Esta semana", "This week"), width: w[1] }, ...(v.results.hasAvg ? [{ label: t("Su promedio", "Their average"), width: w[2] }] : []), ...(hasT ? [{ label: t(`Meta de ${v.results.month}`, `Goal for ${v.results.month}`), width: w[3] }] : [])],
          v.results.rows.map((r) => ({ name: r.name, cells: [{ v: r.week, under: r.toneWord, tone: r.tone }, ...(v.results!.hasAvg ? [{ v: r.avg ?? "—" }] : []), ...(hasT ? [r.target ? { v: r.target, under: r.soFar } : { v: "—" }] : [])] })));
      } else small(t("Sin resultados registrados esta semana.", "No results on record this week."));
      const tr = [...v.trend.lines].sort((x, y) => Number(y.moved) - Number(x.moved)).slice(0, 2);
      if (tr.length) line(t(`Últimas ${v.trend.weeks} semanas, de la más antigua a esta`, `Last ${v.trend.weeks} weeks, oldest to this one`), tr.map((x) => `${x.name} ${x.values}`).join("  |  "));
      if (!v.risk.items.length) line(t("En riesgo", "At risk"), v.risk.none);
      else {
        const shownRisk = v.risk.items.slice(0, REPORT.riskInMail), more = v.risk.items.length - shownRisk.length;
        text.push(`${t("En riesgo", "At risk")}:`);
        row(`<div><b>${esc(t("En riesgo", "At risk"))}:</b></div>`, "0 24px 4px");
        for (const x of shownRisk) {
          text.push(`- [${x.word}] ${x.lead ? `${x.lead}. ` : ""}${x.text}${x.when ? ` (${x.when})` : ""}`);
          row(`<div>${chip(x.tone === "risk" ? "risk" : "attn", x.word)}${x.lead ? ` <b>${a(x.href, x.lead)}</b>` : ""}</div><div style="padding-top:4px">${esc(x.text)}${x.when ? `<span style="color:${C.ink2}"> (${esc(x.when)})</span>` : ""}</div>`, "0 24px 10px");
        }
        if (more > 0) small(t(`y ${more} más en el informe completo.`, `and ${more} more in the full report.`));
      }

      sub(t("Fortaleza para reconocer", "Strength to recognise"));
      if (v.strength) { text.push(v.strength); row(`<div>${chip("ok", t("Reconocer", "Recognise"))}</div><div style="padding-top:4px">${esc(v.strength)}</div>`, "0 24px 10px"); }
      else small(v.noStrength);

      sub(t("Sugerencias", "Suggestions"));
      const sg = v.suggestions;
      if (sg.mode === "ai") {
        const P: [keyof (typeof sg.ai)[number], string][] = [["shows", t("Lo que muestran los datos.", "What the data shows.")], ["cause", t("Posible causa, por validar.", "Possible cause, to validate.")], ["action", t("Acción concreta.", "Concrete action.")], ["check", t("Cómo saber si funcionó, en 2 a 4 semanas.", "How to tell whether it worked, in 2 to 4 weeks.")]];
        for (const x of sg.ai) {
          const cites = t(`Hechos que usa, verificados por SOLU: ${x.cites}.`, `Facts it uses, verified by SOLU: ${x.cites}.`);
          text.push(`[${x.title}]`, ...P.map(([k, l]) => `  ${l} ${x[k]}`), `  ${cites}`);
          row(`<div style="border:1px solid ${C.lineS};padding:12px 14px"><div>${chip("plain", x.title)}</div>${P.map(([k, l]) => `<div style="padding-top:8px"><b>${esc(l)}</b> ${esc(x[k])}</div>`).join("")}<div style="padding-top:8px;${CAPTION}">${esc(cites)}</div></div>`, "0 24px 10px");
        }
      } else if (sg.mode === "rules") {
        for (const x of sg.rules) {
          const said = t(`SOLU le señaló en su cierre: «${x.said}»`, `SOLU pointed out in their closing: “${x.said}”`), ask = t(`Para conversar: ${x.ask}`, `To discuss: ${x.ask}`);
          text.push(`[${t("Regla fija de SOLU", "SOLU's fixed rule")}]`, `  ${said}`, `  ${ask}`);
          row(`<div style="border:1px solid ${C.line};padding:12px 14px"><div>${chip("plain", t("Regla fija de SOLU", "SOLU's fixed rule"))}</div><div style="padding-top:8px">${esc(said)}</div><div style="padding-top:6px">${esc(ask)}</div></div>`, "0 24px 10px");
        }
      }
      if (sg.note) caption(sg.note);

      if (v.questions.length) {
        sub(t("Para conversar", "To discuss"));
        v.questions.forEach((q, k) => { text.push(`${k + 1}. ${q.text}${q.ai ? t(" [IA]", " [AI]") : ""}`); row(`<div>${k + 1}. ${esc(q.text)}${q.ai && !v.questions.every((y) => y.ai) ? ` ${chip("plain", t("IA", "AI"))}` : ""}</div>`, "0 24px 6px"); });
        caption(v.questionsNote);
      }
    }
    sub(t("Seguimiento", "Follow-up"));
    for (const l of followLines(p.follow, o.today, es)) para(l);

    buttons([{ path: `${full}#conversacion`, label: t("Preparar conversación", "Prepare conversation"), main: true }, { path: full, label: t(`Abrir el informe completo de ${v.first}`, `Open ${v.first}'s full report`), main: false }]);
    const pan = `/mi-dia/panorama?de=${p.id}`, panLabel = t(`Ver el panorama de ${v.first}`, `See ${v.first}'s outlook`);
    const note = t(`Nada se crea hasta que lo confirmes en SOLU. ${v.first} puede leer este mismo informe en SOLU.`, `Nothing is created until you confirm it in SOLU. ${v.first} can read this same report in SOLU.`);
    text.push(note, ...(link(pan) ? [`${panLabel}: ${link(pan)}`] : []));
    row(`<div style="${CAPTION}">${esc(note)}${link(pan) ? ` ${a(pan, panLabel)}` : ""}</div>`, "6px 24px 8px");
  }

  // ---------- The foot ----------
  const latest = people.map((p) => p.report.input.at).sort().pop() ?? null;
  const foot = [
    t("Sin puntajes, clasificaciones ni comparaciones entre personas: cada una se lee frente a su propio promedio y su propia meta.", "No scores, rankings or comparisons between people: each one reads against their own average and their own goal."),
    i.preview || !latest
      ? t("No incluye la agenda, los bloques ni las notas de cierre de nadie.", "It does not include anybody's agenda, blocks or closing notes.")
      : t(`Este informe quedó guardado con las cifras que SOLU tenía el ${dayLong(bogotaDay(latest), true)} a las ${bogotaHour(latest)}, para que tú y cada persona conversen sobre los mismos números. No incluye la agenda, los bloques ni las notas de cierre de nadie.`, `This report was kept with the figures SOLU had on ${dayLong(bogotaDay(latest), false)} at ${bogotaHour(latest)}, so that you and each person talk about the same numbers. It does not include anybody's agenda, blocks or closing notes.`),
    i.scope === "all"
      ? t(`Como Gerencia recibes a todas las personas que trabajan en SOLU; nadie recibe su propio informe. Todo sale de lo registrado en SOLU${o.from ? `; este correo interno sale desde ${o.from}` : ""}.`, `As Management you receive everyone who works in SOLU; nobody receives their own report. Everything comes from what is recorded in SOLU${o.from ? `; this internal email goes out from ${o.from}` : ""}.`)
      : t(`Recibes a las personas que acompañas; nadie recibe su propio informe. Todo sale de lo registrado en SOLU${o.from ? `; este correo interno sale desde ${o.from}` : ""}.`, `You receive the people you accompany; nobody receives their own report. Everything comes from what is recorded in SOLU${o.from ? `; this internal email goes out from ${o.from}` : ""}.`),
  ];
  const where = t(`Para verlo en pantalla y leer semanas anteriores, escribe «${WEEK_REPORT_NAME.es}» en la barra de búsqueda de SOLU.`, `To see it on screen and read earlier weeks, type “${WEEK_REPORT_NAME.en}” in SOLU's search bar.`);
  const open = t(`Abrir ${WEEK_REPORT_NAME.es}`, `Open ${WEEK_REPORT_NAME.en}`);
  text.push("", ...foot, where, ...(link(WEEK_REPORT_PATH) ? [link(WEEK_REPORT_PATH)!] : []));
  html.push(`<tr><td style="padding:22px 24px 24px;${FONT};${CAPTION}"><div style="border-top:1px solid ${C.line};padding-top:14px">${foot.map(esc).join("<br>")}<br>${esc(where)}${link(WEEK_REPORT_PATH) ? ` ${a(WEEK_REPORT_PATH, open)}` : ""}</div></td></tr>`);

  const subject = `${i.preview ? t("[Vista previa] ", "[Preview] ") : ""}${t(`SOLU: informe semanal de tu equipo · semana ${span.short} · ${count} ${plural(count, "persona", "personas")}`, `SOLU: your team's weekly report · week of ${span.short} · ${count} ${plural(count, "person", "people")}`)}`;
  const title = t("Informe semanal de tu equipo", "Your team's weekly report");
  const doc = `<!doctype html><html lang="${es ? "es" : "en"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title></head>`
    + `<body style="margin:0;padding:0;background:${C.paper}">`
    + `<div style="display:none;max-height:0;overflow:hidden;font-size:1px;line-height:1px;color:${C.paper}">${esc(lead)}</div>`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:${C.paper}"><tr><td align="center" style="padding:16px 8px">`
    + `<table role="presentation" width="640" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;max-width:640px;background:${C.surface};border:1px solid ${C.line}">`
    + `<tr><td bgcolor="${C.brand}" style="background:${C.brand};padding:20px 24px;${FONT};color:#ffffff"><div style="font-size:12px;line-height:16px;letter-spacing:.08em;font-weight:700;color:#cfe0ee">SOLU USA</div><div style="font-size:24px;line-height:30px;font-weight:700;color:#ffffff">${esc(title)}</div><div style="font-size:13px;line-height:18px;color:#cfe0ee">${esc(t(`Semana: ${span.long}`, `Week: ${span.long}`))}</div></td></tr>`
    + html.join("")
    + `</table></td></tr></table></body></html>`;
  return { subject, preheader: lead, text: [`${title} · ${span.long}`, "", ...text].join("\n"), html: doc };
}
