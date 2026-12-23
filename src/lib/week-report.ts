import type { Lang, Prisma, Role } from "@prisma/client";
import { absentOn } from "./admin-rules";
import { AiError, aiConfigured, aiJson } from "./ai";
import { OUTCOMES, type OutcomeKey } from "./close-rules";
import { db } from "./db";
import { addDays } from "./domain";
import { currentTargets, goalActuals } from "./goals";
import { isHoliday } from "./holidays";
import { enqueue } from "./jobs";
import { isMailUncertain, sendMail } from "./mail";
import { myMondayRow } from "./monday-team";
import { happenings, weekClose } from "./my-close";
import { appUrl, buildPanorama, isSamplePerson } from "./panorama";
import type { Panorama } from "./panorama-rules";
import { isGerencia, WORK_ROLES } from "./permissions";
import { MEETING_KINDS } from "./team-rules";
import { leaderIdsOf, reportIdsOf } from "./team-store";
import { buildWeek } from "./week";
import { iso, weekStartOf } from "./week-rules";
import { TARGET_OF, getWeekMailSettings, weekMailFrom } from "./week-mail";
import { companyMoment, mayTrySend, sendState, type MonthTarget, type SendState, type WeekMailOut } from "./week-mail-rules";
import { freezeTeamMail, teamReportMail, type FollowUp, type TeamMailInput, type TeamMailPerson } from "./week-report-mail";
import {
  AI_SYSTEM, REPORT, WEEK_MAIL_TEAM, WEEK_REPORT_FEATURE, aiContent, aiEligible, aiResult, aiSchema, emptyAi, personReport, personReportPath, readPersonReport, reportFacts, reportPrepDue,
  reportDayOf, teamReportDue, teamReportEarly, teamReportLate, teamRoundDue,
  type AiState, type Lang2, type PersonReport, type ReportAi, type ReportInput, type ReportRisk, type ReportSession,
} from "./week-report-rules";

// INFORME SEMANAL DE MI EQUIPO (owner, 2026-12-23, Email 2): the database side. What it says and how the AI's answer
// is checked are in week-report-rules.ts; how it is drawn, in week-report-mail.ts.
//
//  · WHO. Gerencia receives everyone who works in SOLU; anyone else receives only the people they lead (formal
//    leader or leader of a team). Nobody receives a report about themselves. A sample person, the board and someone
//    inactive never receive and never appear.
//  · WHAT IS READ of a person: the sanctioned leader's read of «Lunes de prospección» (objectives, committed and real
//    time of the Monday session, whether the week was closed), the results and the fixed-rule observations of
//    «Cierre de la semana», the month's goals, and what «Mi panorama» marks as at risk outside the person's own
//    to-dos. Never a block, a title, a note or the note of a closing: those columns are not read here.
//  · PREPARED BEFORE, SENT ONCE. One job per person builds the facts and asks the AI, early on the company's first
//    working day. At 7:00 each recipient's email is built from what is kept, the reports in it are frozen, and the
//    send is marked in WeekMailSend BEFORE the email leaves. At sending time the AI is never asked.
//  · The AI receives figures, short facts and their identifiers, with the person as a placeholder. Whatever it
//    answers is checked on the server before it is kept; if it is off or fails, the report goes with SOLU's fixed rules.

type Viewer = { id: string; role: Role };
const SAMPLE = "@ejemplo.solu";
/** Real people who work in SOLU: never a sample person, never the board, never someone inactive. */
const REPORTED = { active: true, role: { in: WORK_ROLES }, NOT: { email: { endsWith: SAMPLE } } } satisfies Prisma.UserWhereInput;
const PERSON = { id: true, name: true, email: true, lang: true, role: true, workdayMinutes: true, bufferPct: true, createdAt: true } as const;
type Person = { id: string; name: string; email: string; lang: Lang; role: Role; workdayMinutes: number; bufferPct: number; createdAt: Date };

const DAY = 864e5;
const L2 = (l: string): Lang2 => (l === "EN" ? "EN" : "ES");
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);
/** A week typed in an address or kept in a job: only a real Monday is a week. */
export function weekOf(week: string | null | undefined): Date | null {
  if (!week || !/^\d{4}-\d{2}-\d{2}$/.test(week)) return null;
  const d = new Date(`${week}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) || d.getUTCDay() !== 1 ? null : d;
}
/** The week a report is about at this moment: the one that ended before this week began. */
export const lastWeek = (now = new Date()) => iso(new Date(weekStartOf(companyMoment(now).day).getTime() - 7 * DAY));
async function mapLimit<T, R>(xs: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(xs.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, xs.length) }, async () => { while (next < xs.length) { const j = next++; out[j] = await f(xs[j]); } }));
  return out;
}

// ---------- Who reads whom ----------

export type ReportScope = { /** all: Gerencia, everyone who works in SOLU · leader: the people the viewer leads */ kind: "all" | "leader"; ids: string[] };

/** The people whose weekly report this viewer receives and may open. Gerencia: everyone who works in SOLU except
 *  other people of Gerencia (unless one of them has this viewer as leader on record). Anyone else, Dirección
 *  Comercial included: only the people they lead as formal leader or as leader of a team. Never themselves. The
 *  answer comes from the signed-in person alone: an address never widens it. */
export async function reportScope(viewer: Viewer): Promise<ReportScope> {
  const kind = isGerencia(viewer) ? "all" : "leader";
  const [me, led] = await Promise.all([db.user.count({ where: { id: viewer.id, ...REPORTED } }), reportIdsOf(viewer.id)]);
  if (!me) return { kind, ids: [] };
  const rows = await db.user.findMany({
    where: { ...REPORTED, id: { not: viewer.id }, AND: [kind === "all" ? { OR: [{ role: { not: "GERENCIA" } }, { id: { in: led } }] } : { id: { in: led } }] },
    select: { id: true }, orderBy: { name: "asc" },
  });
  return { kind, ids: rows.map((r) => r.id) };
}

export type Recipient = { id: string; name: string; email: string; lang: Lang; role: Role; /** leader on record · Gerencia by its role */ how: "leader" | "gerencia" };

/** Who receives the report about this person: their leaders on record and Gerencia. The mirror of `reportScope`. */
export async function recipientsOf(personId: string): Promise<Recipient[]> {
  const person = await db.user.findFirst({ where: { id: personId, ...REPORTED }, select: { role: true } });
  if (!person) return [];
  const led = await leaderIdsOf(personId);
  const rows = await db.user.findMany({
    where: { ...REPORTED, id: { not: personId }, AND: [{ OR: [{ id: { in: led } }, ...(person.role === "GERENCIA" ? [] : [{ role: "GERENCIA" as Role }])] }] },
    select: { id: true, name: true, email: true, lang: true, role: true }, orderBy: { name: "asc" },
  });
  return rows.map((r) => ({ ...r, how: led.includes(r.id) ? ("leader" as const) : ("gerencia" as const) }));
}

export type ReadAs = "self" | "leader" | "gerencia";
/** May this viewer read the report about this person, and as what? The person reads their own (decision E-03:
 *  what is written about a person is visible to them). Null = no. */
export async function canReadReport(viewer: Viewer, personId: string): Promise<ReadAs | null> {
  if (viewer.id === personId) return (await db.user.count({ where: { id: personId, ...REPORTED } })) ? "self" : null;
  const s = await reportScope(viewer);
  return s.ids.includes(personId) ? (s.kind === "all" ? "gerencia" : "leader") : null;
}

// ---------- The facts of one person's week ----------

/**
 * Everything SOLU keeps about one person's week for the report, as it stands at `now`. Only reads.
 * `langs`: the languages the lines of «En riesgo» are read in (they are sentences of «Mi panorama»).
 */
export async function computeInput(p: Person, weekStart: Date, now: Date, langs: Lang2[] = ["ES", "EN"]): Promise<ReportInput> {
  const day = companyMoment(now).day;
  // Only whether the person was away: the kind and the note of an absence are not read.
  const awayRows = await db.absenceRecord.findMany({ where: { userId: p.id, status: "APPROVED", startsOn: { lte: addDays(weekStart, 6) }, endsOn: { gte: weekStart } }, select: { status: true, startsOn: true, endsOn: true } });
  const weekdays = [0, 1, 2, 3, 4].map((k) => addDays(weekStart, k));
  const holidays = weekdays.filter((d) => isHoliday(d)).length;
  const awayDays = weekdays.filter((d) => !isHoliday(d) && absentOn(awayRows, d)).length;

  const want: Lang2[] = langs.length ? [...new Set(langs)] : ["ES"];
  const pans = new Map<Lang2, Promise<Panorama | null>>(want.map((l) => [l, buildPanorama(p.id, l, day)]));
  // The week as «Mi semana» reads it, without asking Outlook and without making the week's repeating blocks. Of it
  // only the planned minutes by family are used, through «Cierre de la semana».
  const week = await buildWeek({ ...p, outlookConnectedAt: null }, weekStart, day, { agenda: Promise.resolve({ events: [], error: null }), look: true, panorama: pans.get(L2(p.lang)) ?? pans.get(want[0]) });
  // The month's goal is the one of the month the week's Friday falls in.
  const period = iso(addDays(weekStart, 4)).slice(0, 7);
  const [close, row, targetRows, panEs, panEn] = await Promise.all([
    weekClose(p, week, day, p.createdAt),
    myMondayRow(p.id, weekStart, day),
    currentTargets(p.id, period),
    pans.get("ES") ?? Promise.resolve(null),
    pans.get("EN") ?? Promise.resolve(null),
  ]);

  // The person's own last weeks: as many as they have, up to four with the week reported.
  const back = Math.min(REPORT.trendWeeks - 1, close.weeksBack);
  const starts = Array.from({ length: back }, (_, k) => addDays(weekStart, -7 * (back - k)));
  const earlier = await Promise.all(starts.map((s) => happenings(p.id, s, addDays(s, 7))));
  const trendRows = Object.fromEntries(OUTCOMES.map((k) => [k, [...earlier.map((h) => h.counts[k]), close.outcomes[k]]])) as Record<OutcomeKey, number[]>;

  const wanted = (Object.entries(TARGET_OF) as [OutcomeKey, string][]).map(([k, metric]) => ({ k, row: targetRows.find((r) => r.metric === metric && Number(r.target) > 0) })).filter((x) => x.row);
  let targets: ReportInput["targets"] = null;
  if (wanted.length) {
    const actual = (await goalActuals(p.id, period)).values;
    targets = { month: period, rows: Object.fromEntries(wanted.map((x) => [x.k, { target: Number(x.row!.target), actual: actual[TARGET_OF[x.k]!] } satisfies MonthTarget])) };
  }

  // «En riesgo»: what «Mi panorama» marks as a risk or as needing care now. The person's own to-dos are left out:
  // their lines carry the titles of the person's blocks.
  const textOf = (pan: Panorama | null) => new Map((pan?.areas ?? []).flatMap((a) => [...a.care, ...a.coming].map((x) => [x.key, x.text] as const)));
  const titleOf = (pan: Panorama | null) => new Map((pan?.areas ?? []).map((a) => [a.key as string, a.title] as const));
  const tEs = textOf(panEs), tEn = textOf(panEn), nEs = titleOf(panEs), nEn = titleOf(panEn);
  const risk: ReportRisk[] = [], seen = new Set<string>();
  for (const a of (panEs ?? panEn)?.areas ?? []) {
    if (a.key === "tasks") continue;
    for (const x of [...a.care, ...a.coming]) {
      if (x.tone === "info" || seen.has(x.key)) continue;
      seen.add(x.key);
      risk.push({
        key: x.key, area: a.key, areaName: { es: nEs.get(a.key) ?? nEn.get(a.key) ?? a.title, en: nEn.get(a.key) ?? nEs.get(a.key) ?? a.title }, tone: x.tone,
        lead: [x.who, x.code].filter(Boolean).join(" · "), text: { es: tEs.get(x.key) ?? x.text, en: tEn.get(x.key) ?? x.text }, href: x.href || null, in: x.in,
      });
    }
  }

  const w = row?.week;
  const session: ReportSession = w ? { committed: w.committed, real: w.real, held: w.held, state: w.state, paused: w.paused } : { committed: null, real: 0, held: false, state: "none", paused: false };
  return {
    week: iso(weekStart), at: now.toISOString(), role: p.role,
    workdays: 5 - holidays - awayDays, holidays, awayDays,
    closedAt: w?.closedAt ?? close.closed?.at ?? null,
    goals: (row?.goals ?? []).map((g) => ({ kind: g.kind, text: g.text, target: g.target, total: g.progress.total, counted: g.progress.counted, result: g.result, carried: g.carried })),
    session,
    outcomes: close.outcomes, avg: close.avg, weeksBack: close.weeksBack,
    targets,
    trend: { weeks: [...starts.map(iso), iso(weekStart)], rows: trendRows },
    planned: { byFamily: close.plannedBy, total: close.plannedTotal },
    risk,
    // Of each observation only what SOLU told the person: never what it would do about it in their agenda.
    insights: close.insights.map((x) => ({ key: x.key, kind: x.kind, fact: x.fact, ask: x.ask })),
  };
}

// ---------- The AI ----------

/** The request to the AI, as one function so the tests can put a stand-in in its place. */
export type AiCall = (o: { system: string; content: string; schema: Record<string, unknown> }) => Promise<unknown>;
const askAi: AiCall = (o) => aiJson<unknown>({ feature: WEEK_REPORT_FEATURE, userName: "SOLU", system: o.system, content: [{ type: "text", text: o.content }], schema: o.schema });
const within = <T>(ms: number, p: Promise<T>): Promise<T> => new Promise((res, rej) => {
  const t = setTimeout(() => rej(new AiError("API", "the AI took too long")), ms);
  p.then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); });
});

/** The suggestions of one report. `ai`: the function that asks (a stand-in in tests) · null = do not ask now. */
async function suggest(input: ReportInput, langs: Lang2[], ai: AiCall | null | undefined): Promise<ReportAi> {
  const may = aiEligible(input);
  if (may !== "ok") return emptyAi(may, langs);
  if (ai === null) return emptyAi(aiConfigured() ? "FAILED" : "OFF", langs);
  if (!ai && !aiConfigured()) return emptyAi("OFF", langs);
  const facts = reportFacts(input);
  try {
    const raw = await within(REPORT.aiWaitSeconds * 1000, (ai ?? askAi)({ system: AI_SYSTEM, content: JSON.stringify(aiContent(input, facts, langs)), schema: aiSchema(langs) }));
    // Whatever came back is checked here: facts that exist, figures that match, nothing out of bounds.
    return aiResult(raw, facts, langs);
  } catch (e) {
    if (!(e instanceof AiError)) throw e;
    if (e.code === "OFF") return emptyAi("OFF", langs);
    console.error("week report: the AI did not answer", e.code);
    return emptyAi("FAILED", langs);
  }
}

// ---------- Preparing and keeping ----------

/** How a prepare ended: the state of its suggestions, or why nothing was written. */
export type Prepared = AiState | "frozen" | "kept" | "nobody";
const FINAL: string[] = ["AI", "RULES", "FEW", "AWAY"];

/**
 * One person's report of one week: the facts as they stand now and the suggestions. Kept once per person and week.
 *  · A report that already went out in an email is frozen: nothing changes it.
 *  · One that already has its final suggestions is not asked again (the AI is paid for once per person and week).
 *  · One the AI failed on is tried again, with the figures of that moment.
 * `ai`: the tests' stand-in · null = keep the facts without asking the AI (at sending time).
 */
export async function prepareReport(personId: string, week: string, now = new Date(), o: { ai?: AiCall | null } = {}): Promise<Prepared> {
  const weekStart = weekOf(week);
  if (!weekStart || teamReportEarly(week, now)) return "nobody";
  const p = await db.user.findFirst({ where: { id: personId, ...REPORTED }, select: PERSON });
  if (!p) return "nobody";
  const had = await db.weekReport.findUnique({ where: { week_userId: { week: weekStart, userId: p.id } }, select: { aiState: true, frozenAt: true } });
  if (had?.frozenAt) return "frozen";
  if (had && (FINAL.includes(had.aiState) || o.ai === null)) return "kept";
  const readers = await recipientsOf(p.id);
  // The suggestions are written once, in the language of the person and of everyone who receives their report.
  const langs = [...new Set<Lang2>([L2(p.lang), ...readers.map((r) => L2(r.lang))])];
  const input = await computeInput(p, weekStart, now);
  const ai = await suggest(input, langs, o.ai);
  const data = personReport(p.name, input, ai) as unknown as Prisma.InputJsonValue;
  if (had) {
    const got = await db.weekReport.updateMany({ where: { week: weekStart, userId: p.id, frozenAt: null }, data: { data, aiState: ai.state } });
    if (!got.count) return "frozen";
  } else {
    // Another round wrote it first: theirs stays.
    try { await db.weekReport.create({ data: { week: weekStart, userId: p.id, data, aiState: ai.state } }); } catch { return "kept"; }
  }
  return ai.state;
}

type Kept = { report: PersonReport; frozenAt: Date | null; at: Date };
async function keptReports(weekStart: Date, ids: string[]): Promise<Map<string, Kept>> {
  const out = new Map<string, Kept>();
  if (!ids.length) return out;
  const rows = await db.weekReport.findMany({ where: { week: weekStart, userId: { in: ids } }, select: { userId: true, data: true, frozenAt: true, updatedAt: true } });
  for (const r of rows) { const rep = readPersonReport(r.data); if (rep) out.set(r.userId, { report: rep, frozenAt: r.frozenAt, at: r.updatedAt }); }
  return out;
}

/** The report as it would read now, for looking before it is prepared. Rules only, and nothing is kept. */
async function liveReport(personId: string, weekStart: Date, now: Date, langs: Lang2[]): Promise<PersonReport | null> {
  const p = await db.user.findFirst({ where: { id: personId, ...REPORTED }, select: PERSON });
  if (!p) return null;
  const input = await computeInput(p, weekStart, now, langs);
  const may = aiEligible(input);
  return personReport(p.name, input, emptyAi(may === "ok" ? "PREVIEW" : may, langs));
}

// ---------- Follow-up ----------

/** What the reader and the person agreed the last time they talked, and the next conversation between the two.
 *  Only conversations of these two people: a conversation with someone else is theirs. Never sent to the AI. */
export async function followUp(readerId: string, personId: string): Promise<FollowUp> {
  const between = { userId: personId, withId: readerId };
  const [last, next] = await Promise.all([
    db.developmentMeeting.findFirst({ where: { ...between, status: "HELD" }, orderBy: [{ heldOn: "desc" }, { scheduledOn: "desc" }], select: { id: true, kind: true, heldOn: true, scheduledOn: true } }),
    db.developmentMeeting.findFirst({ where: { ...between, status: "PLANNED" }, orderBy: { scheduledOn: "asc" }, select: { id: true, scheduledOn: true } }),
  ]);
  const commitments = last ? await db.developmentCommitment.findMany({ where: { meetingId: last.id, userId: personId }, orderBy: { dueOn: "asc" }, take: 5, select: { what: true, dueOn: true, status: true, closedAt: true, owner: { select: { name: true } } } }) : [];
  return {
    last: last ? { kind: MEETING_KINDS[last.kind] ?? { es: "Conversación", en: "Conversation" }, heldOn: iso(last.heldOn ?? last.scheduledOn) } : null,
    commitments: commitments.map((c) => ({ what: c.what, owner: c.owner.name, due: iso(c.dueOn), status: c.status, closedOn: c.closedAt ? iso(companyMoment(c.closedAt).day) : null })),
    next: next ? { id: next.id, on: iso(next.scheduledOn) } : null,
  };
}

// ---------- What one reader sees of a week ----------

type Reader = Viewer & { name: string; lang: Lang };
export type TeamBuilt = {
  week: string; scope: ReportScope["kind"];
  people: TeamMailPerson[];
  /** people of the reader with no report to show for that week */ missing: { id: string; name: string }[];
  /** some of it is not kept yet: figures of this moment, fixed rules only */ live: boolean;
  /** when the reports of that week were frozen (the first email that carried them) */ frozenAt: Date | null;
  /** when the kept figures were taken */ at: Date | null;
};

/**
 * The reports of the reader's people for one week.
 *  · kept: only what is kept;
 *  · preview: what is kept, and for whoever has none yet the report as it would read now (nothing is written);
 *  · send: whoever has none gets theirs kept now, without the AI, and every report of the reader is frozen.
 */
async function teamPeople(reader: Reader, weekStart: Date, now: Date, mode: "kept" | "preview" | "send"): Promise<TeamBuilt> {
  const scope = await reportScope(reader), week = iso(weekStart);
  if (mode === "send") {
    const have = await keptReports(weekStart, scope.ids);
    for (const id of scope.ids) {
      if (have.has(id)) continue;
      // One person's failure never stops the rest: they are named in the email as not prepared.
      try { await prepareReport(id, week, now, { ai: null }); } catch (e) { console.error("week report: one person's report could not be built", errText(e)); }
    }
    await db.weekReport.updateMany({ where: { week: weekStart, userId: { in: scope.ids }, frozenAt: null }, data: { frozenAt: now } });
  }
  const [kept, names] = await Promise.all([keptReports(weekStart, scope.ids), db.user.findMany({ where: { id: { in: scope.ids } }, select: { id: true, name: true } })]);
  const nameOf = new Map(names.map((u) => [u.id, u.name]));
  let live = false;
  const built = await mapLimit(scope.ids, 3, async (id): Promise<TeamMailPerson | null> => {
    let rep = kept.get(id)?.report ?? null;
    if (!rep && mode === "preview") {
      try { rep = await liveReport(id, weekStart, now, [L2(reader.lang)]); live = live || !!rep; }
      catch (e) { console.error("week report: one person's preview could not be built", errText(e)); }
    }
    return rep ? { id, name: rep.name, report: rep, follow: await followUp(reader.id, id) } : null;
  });
  const people = built.filter((x): x is TeamMailPerson => !!x);
  const got = new Set(people.map((x) => x.id));
  const frozen = [...kept.values()].map((k) => k.frozenAt).filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
  const at = [...kept.values()].map((k) => k.at).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
  return { week, scope: scope.kind, people, missing: scope.ids.filter((id) => !got.has(id)).map((id) => ({ id, name: nameOf.get(id) ?? "" })), live, frozenAt: frozen, at };
}

const mailOf = (b: TeamBuilt, reader: Reader, now: Date, preview: boolean): { input: TeamMailInput; mail: WeekMailOut } => {
  const input: TeamMailInput = { week: b.week, scope: b.scope, people: b.people, preview, missing: b.missing.map((m) => m.name).filter(Boolean) };
  return { input, mail: teamReportMail(input, reader, { url: appUrl(), from: weekMailFrom(), today: iso(companyMoment(now).day) }) };
};

export type TeamReportView = TeamBuilt & { mail: WeekMailOut | null };
/** The reader's team report of one week, for the page. `preview`: also show, with the figures of this moment, whoever
 *  has no report kept yet. Only for the week that just ended; an older week shows what is kept. Writes nothing. */
export async function teamReportView(reader: Reader, week: string, now = new Date(), o: { preview?: boolean } = {}): Promise<TeamReportView | null> {
  const weekStart = weekOf(week);
  if (!weekStart || teamReportEarly(week, now)) return null;
  const b = await teamPeople(reader, weekStart, now, o.preview && week === lastWeek(now) ? "preview" : "kept");
  return { ...b, mail: b.people.length ? mailOf(b, reader, now, !b.frozenAt).mail : null };
}

export type PersonReportView = {
  as: ReadAs; week: string; report: PersonReport | null;
  /** kept (and when its figures were taken) or the figures of this moment */ kept: boolean; at: Date | null; frozenAt: Date | null;
  /** only for a leader or Gerencia: their own conversations with the person */ follow: FollowUp | null;
  /** the weeks with a report kept about this person, latest first */ weeks: string[];
};
/** One person's full report of a week. Null = this viewer may not read it (the page answers «not found»). The week
 *  that just ended shows as it would read now while nothing is kept; an older week only what is kept. */
export async function personReportView(viewer: Viewer & { lang: Lang }, personId: string, week: string | null, now = new Date()): Promise<PersonReportView | null> {
  const as = await canReadReport(viewer, personId);
  if (!as) return null;
  const rows = await db.weekReport.findMany({ where: { userId: personId }, orderBy: { week: "desc" }, take: 12, select: { week: true } });
  const weeks = rows.map((r) => iso(r.week));
  const last = lastWeek(now);
  const wanted = weekOf(week) ? week! : weeks[0] ?? last;
  const weekStart = weekOf(wanted)!;
  const kept = (await keptReports(weekStart, [personId])).get(personId) ?? null;
  let report = kept?.report ?? null;
  if (!report && wanted === last) {
    try { report = await liveReport(personId, weekStart, now, [L2(viewer.lang)]); }
    catch (e) { console.error("week report: the report could not be built", errText(e)); }
  }
  return { as, week: wanted, report, kept: !!kept, at: kept?.at ?? null, frozenAt: kept?.frozenAt ?? null, follow: as === "self" ? null : await followUp(viewer.id, personId), weeks };
}

/** The weeks with a report kept about any of the reader's people, latest first. */
export async function reportWeeks(ids: string[], take = 12): Promise<string[]> {
  if (!ids.length) return [];
  const rows = await db.weekReport.findMany({ where: { userId: { in: ids } }, distinct: ["week"], orderBy: { week: "desc" }, take, select: { week: true } });
  return rows.map((r) => iso(r.week));
}

// ---------- Sending, once per recipient and week ----------

type Sender = typeof sendMail;
export type TeamSendOutcome = "sent" | "uncertain" | "failed" | "already" | "off" | "early" | "late" | "nobody" | "empty";

/**
 * One recipient's team report of one week. Safe to call twice, from two rounds at once or after a restart, exactly
 * as «Mi semana por correo»: the email is built first, the send is marked in WeekMailSend BEFORE it leaves (the
 * unique row is the lock), and afterwards the row says how it went. Only a send that clearly failed is tried again,
 * three times in all; an uncertain one waits for Gerencia (`by` = that decision).
 * Building it freezes the reports it carries: from then on the leader and the person read the same figures.
 */
export async function sendTeamReport(recipientId: string, week: string, now = new Date(), o: { send?: Sender; by?: string } = {}): Promise<TeamSendOutcome> {
  const weekStart = weekOf(week);
  if (!weekStart) return "nobody";
  if (teamReportEarly(week, now)) return "early";
  if (teamReportLate(week, now)) return "late";
  if (!(await getWeekMailSettings()).value.team) return "off";
  const r = await db.user.findFirst({ where: { id: recipientId, ...REPORTED }, select: { id: true, name: true, email: true, lang: true, role: true } });
  if (!r || !r.email || isSamplePerson(r.email)) return "nobody";
  const row = await db.weekMailSend.findUnique({ where: { kind_week_userId: { kind: WEEK_MAIL_TEAM, week: weekStart, userId: r.id } } });
  const state: SendState | null = row ? sendState(row, now) : null;
  const reopen = !!o.by && !!row && (state === "UNCERTAIN" || state === "FAILED");
  if (!reopen && !mayTrySend(row)) return "already";

  const failed = async (e: unknown) => {
    const data = { status: "FAILED", error: errText(e), toAddr: r.email };
    if (row) await db.weekMailSend.updateMany({ where: { id: row.id, updatedAt: row.updatedAt }, data: { ...data, attempts: { increment: 1 } } });
    else await db.weekMailSend.create({ data: { kind: WEEK_MAIL_TEAM, week: weekStart, userId: r.id, ...data } }).catch(() => null);
    return "failed" as const;
  };

  let built: TeamBuilt, out: { input: TeamMailInput; mail: WeekMailOut };
  try {
    built = await teamPeople(r, weekStart, now, "send");
    if (!built.people.length && !built.missing.length) return "empty";
    if (!built.people.length) throw new Error("no report of this recipient's people could be built");
    out = mailOf(built, r, now, false);
  } catch (e) {
    console.error("week report: build failed", errText(e));
    return failed(e);
  }

  const mark = { status: "SENDING", toAddr: r.email, subject: out.mail.subject.slice(0, 300), error: null, data: freezeTeamMail(out.input, r.lang) as unknown as Prisma.InputJsonValue, ...(reopen ? { reviewedByName: o.by, reviewedAt: new Date(), review: "RESENT" } : {}) };
  let id: string;
  if (row) {
    const got = await db.weekMailSend.updateMany({ where: { id: row.id, status: row.status, updatedAt: row.updatedAt }, data: { ...mark, attempts: { increment: 1 } } });
    if (!got.count) return "already";
    id = row.id;
  } else {
    try { id = (await db.weekMailSend.create({ data: { kind: WEEK_MAIL_TEAM, week: weekStart, userId: r.id, ...mark }, select: { id: true } })).id; }
    catch { return "already"; }
  }
  try {
    await (o.send ?? sendMail)({ to: { address: r.email, name: r.name }, subject: out.mail.subject, text: out.mail.text, html: out.mail.html, senderName: "SOLU" });
    await db.weekMailSend.update({ where: { id }, data: { status: "SENT", sentAt: new Date() } });
    return "sent";
  } catch (e) {
    const unsure = isMailUncertain(e);
    await db.weekMailSend.update({ where: { id }, data: { status: unsure ? "UNCERTAIN" : "FAILED", error: errText(e) } }).catch(() => null);
    return unsure ? "uncertain" : "failed";
  }
}

/** Gerencia's test: the report as it reads now, only to their own address. No record, nothing kept, nothing frozen,
 *  and it does not count as the week's send. */
export async function sendTeamTest(reader: Reader & { email: string }, now = new Date(), o: { send?: Sender } = {}): Promise<"sent" | "empty" | "failed"> {
  const weekStart = weekOf(lastWeek(now))!;
  try {
    const b = await teamPeople(reader, weekStart, now, "preview");
    if (!b.people.length) return "empty";
    const { mail } = mailOf(b, reader, now, true);
    await (o.send ?? sendMail)({ to: { address: reader.email, name: reader.name }, subject: mail.subject, text: mail.text, html: mail.html, senderName: "SOLU" });
    return "sent";
  } catch (e) {
    console.error("week report: the test could not be sent", errText(e));
    return "failed";
  }
}

// ---------- The worker's rounds ----------

/** One job per person with someone to receive their report. With the AI on, a few people per round: a round has
 *  about 45 seconds in all and each answer of the AI takes some of them. */
async function queuePrep(week: string, now: Date, only?: string[]): Promise<{ queued: number; people: number; noReader: number }> {
  const people = await db.user.findMany({ where: { ...REPORTED, ...(only ? { id: { in: only } } : {}) }, orderBy: { name: "asc" }, select: { id: true } });
  const spread = aiConfigured();
  let queued = 0, k = 0, noReader = 0;
  for (const p of people) {
    if (!(await recipientsOf(p.id)).some((r) => r.email)) { noReader++; continue; }
    const runAfter = new Date(now.getTime() + (spread ? Math.floor(k / REPORT.perRound) * REPORT.roundMinutes * 60e3 : 0));
    if (await enqueue("WEEK_REPORT_ONE", { userId: p.id, week }, { dedupeKey: `WEEK_REPORT_ONE@${week}:${p.id}`, maxAttempts: REPORT.tries, runAfter })) queued++;
    k++;
  }
  return { queued, people: people.length - noReader, noReader };
}

/** Early on the company's first working day of the week: the reports of the week that ended are prepared, one job
 *  per person, before sending time. Nothing is prepared while the report is turned off (the AI is not paid for). */
export async function weekReportRound(now = new Date()): Promise<string> {
  const due = reportPrepDue(now);
  if (!due) return "nothing due now";
  if (!(await getWeekMailSettings()).value.team) return `${due.day}: off`;
  const q = await queuePrep(due.week, now);
  return `${due.day}: week ${due.week}, people ${q.people}, queued ${q.queued}${q.noReader ? `, nobody to receive theirs ${q.noReader}` : ""}`;
}

/** One person's job. When the AI failed the job throws, so the worker tries again later; after the last try the
 *  report stays with SOLU's fixed rules and says so. */
export async function weekReportJob(payload: Record<string, unknown>, o: { ai?: AiCall } = {}): Promise<string> {
  const userId = String(payload.userId ?? ""), week = String(payload.week ?? "");
  if (!userId || !weekOf(week)) return "no person or week";
  const r = await prepareReport(userId, week, new Date(), o);
  if (r === "FAILED") throw new Error("the AI did not answer; the report keeps SOLU's fixed rules for now");
  return r;
}

/** The recipients whose team report is due at this moment: it is turned on, they are real people with an address
 *  and someone to read about, and today is THEIR first working day of the week, past 7:00. */
export async function teamDueNow(now = new Date()) {
  const on = (await getWeekMailSettings()).value.team;
  const { day } = companyMoment(now), thisWeek = weekStartOf(day), week = iso(new Date(thisWeek.getTime() - 7 * DAY));
  const none = { on, day: iso(day), week, due: [] as { id: string; ids: string[] }[], notToday: 0, away: 0 };
  if (!on) return none;
  const [people, awayRows] = await Promise.all([
    db.user.findMany({ where: REPORTED, orderBy: { name: "asc" }, select: { id: true, email: true, role: true } }),
    db.absenceRecord.findMany({ where: { status: "APPROVED", startsOn: { lte: addDays(thisWeek, 6) }, endsOn: { gte: thisWeek } }, select: { userId: true, status: true, startsOn: true, endsOn: true } }),
  ]);
  const out = { ...none };
  for (const p of people) {
    if (!p.email) continue;
    const scope = await reportScope(p);
    if (!scope.ids.length) continue;
    const mine = awayRows.filter((a) => a.userId === p.id);
    const away = (d: Date) => absentOn(mine, d);
    if (teamReportDue(now, away)) out.due.push({ id: p.id, ids: scope.ids });
    else if ([0, 1, 2, 3, 4].every((k) => { const d = addDays(thisWeek, k); return isHoliday(d) || away(d); })) out.away++;
    else out.notToday++;
  }
  return out;
}

/** Every working day from 7:00: one job per recipient whose report is due today, so a slow or failing recipient
 *  never holds the rest. If a report of theirs is still being prepared (the report was turned on late, or there are
 *  many people), the missing ones are queued and the sends wait one round; after that they go with what is kept. */
export async function teamMailRound(now = new Date()): Promise<string> {
  const day = teamRoundDue(now);
  if (!day) return "nothing due now";
  const d = await teamDueNow(now);
  if (!d.on) return `${day}: off`;
  const part = (n: number, label: string) => (n ? `, ${label} ${n}` : "");
  if (!d.due.length) return `${day}: due 0${part(d.notToday, "not their first working day")}${part(d.away, "away all week")}`;
  const ids = [...new Set(d.due.flatMap((x) => x.ids))], weekStart = weekOf(d.week)!;
  const have = new Set((await db.weekReport.findMany({ where: { week: weekStart, userId: { in: ids } }, select: { userId: true } })).map((r) => r.userId));
  const lacking = ids.filter((id) => !have.has(id));
  let wait = false;
  if (lacking.length && aiConfigured()) {
    await queuePrep(d.week, now, lacking);
    wait = (await db.job.count({ where: { kind: "WEEK_REPORT_ONE", status: { in: ["PENDING", "RUNNING"] }, dedupeKey: { in: lacking.map((id) => `WEEK_REPORT_ONE@${d.week}:${id}`) } } })) > 0;
  }
  let queued = 0;
  for (const r of d.due) {
    const runAfter = new Date(now.getTime() + (wait && r.ids.some((id) => !have.has(id)) ? REPORT.roundMinutes * 60e3 : 0));
    if (await enqueue("WEEK_TEAM_ONE", { userId: r.id, week: d.week }, { dedupeKey: `WEEK_TEAM_ONE@${d.week}:${r.id}`, maxAttempts: REPORT.tries, runAfter })) queued++;
  }
  return `${day}: week ${d.week}, due ${d.due.length}, queued ${queued}${part(wait ? lacking.length : 0, "reports still being prepared")}${part(d.notToday, "not their first working day")}${part(d.away, "away all week")}`;
}

/** One recipient's job. A send that clearly failed throws, so the worker tries again later. */
export async function teamMailJob(payload: Record<string, unknown>): Promise<string> {
  const userId = String(payload.userId ?? ""), week = String(payload.week ?? "");
  if (!userId || !weekOf(week)) return "no person or week";
  const r = await sendTeamReport(userId, week);
  if (r === "failed") throw new Error("the team's weekly report did not go out");
  return r;
}

// ---------- What the other emails need to know ----------

/** Who receives this report about whom while it is turned on, as «recipient|person». «Mi panorama» leaves those
 *  people out of its weekly email to that leader: one email about a person, not two (owner's OK, 2026-12-23).
 *  Decided by the switch and by who leads whom, never by how a send went. */
export async function teamReportPairs(): Promise<Set<string>> {
  const out = new Set<string>();
  if (!(await getWeekMailSettings()).value.team) return out;
  const people = await db.user.findMany({ where: REPORTED, select: { id: true } });
  for (const p of people) for (const r of await recipientsOf(p.id)) if (r.email) out.add(`${r.id}|${p.id}`);
  return out;
}

/** «Lo que recibe tu líder», for the person's own email of a week: who receives the report about them, the day
 *  the report of that week goes out and where they read the same in SOLU. Null while the report is off or nobody receives theirs. */
export async function leaderReportFor(personId: string, week: string): Promise<{ names: string[]; gerencia: boolean; day: string; path: string } | null> {
  if (!(await getWeekMailSettings()).value.team) return null;
  const readers = (await recipientsOf(personId)).filter((r) => r.email);
  if (!readers.length) return null;
  return { names: readers.filter((r) => r.how === "leader").map((r) => r.name), gerencia: readers.some((r) => r.how === "gerencia"), day: reportDayOf(week), path: personReportPath(personId) };
}

// ---------- What Gerencia sees ----------

export type TeamSend = { id: string; userId: string; name: string; state: SendState; attempts: number; at: Date; error: string | null; reviewedByName: string | null; review: string | null };

/** The record of a week's sends of the team report, with how each one reads now. Names only: never what an email said. */
export async function teamSends(week: Date, now = new Date()): Promise<TeamSend[]> {
  const rows = await db.weekMailSend.findMany({ where: { kind: WEEK_MAIL_TEAM, week }, select: { id: true, userId: true, status: true, attempts: true, updatedAt: true, sentAt: true, error: true, reviewedByName: true, review: true, user: { select: { name: true } } }, orderBy: { user: { name: "asc" } } });
  return rows.map((r) => ({ id: r.id, userId: r.userId, name: r.user.name, state: sendState(r, now), attempts: r.attempts, at: r.sentAt ?? r.updatedAt, error: r.error, reviewedByName: r.reviewedByName, review: r.review }));
}

/** How the reports of a week stand, for Gerencia: how many are kept and where their suggestions come from. */
export async function prepState(week: Date): Promise<{ total: number; by: Partial<Record<AiState, number>>; frozen: number }> {
  const rows = await db.weekReport.findMany({ where: { week }, select: { aiState: true, frozenAt: true } });
  const by: Partial<Record<AiState, number>> = {};
  for (const r of rows) by[r.aiState as AiState] = (by[r.aiState as AiState] ?? 0) + 1;
  return { total: rows.length, by, frozen: rows.filter((r) => r.frozenAt).length };
}

/** The last time the worker's rounds queued something, for the screen. */
export async function lastTeamRounds() {
  const [prep, send] = await Promise.all([
    db.job.findFirst({ where: { kind: "WEEK_REPORT", status: "DONE", result: { contains: "queued" } }, orderBy: { doneAt: "desc" }, select: { doneAt: true, result: true } }),
    db.job.findFirst({ where: { kind: "WEEK_TEAM", status: "DONE", result: { contains: "queued" } }, orderBy: { doneAt: "desc" }, select: { doneAt: true, result: true } }),
  ]);
  return { prep, send };
}
