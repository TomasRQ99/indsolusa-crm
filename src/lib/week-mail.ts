import type { Lang, Prisma, Role } from "@prisma/client";
import { absentOn } from "./admin-rules";
import { getDayMailSettings } from "./day-mail";
import { db } from "./db";
import { addDays } from "./domain";
import { getFocusPolicy } from "./focus";
import { currentTargets, goalActuals } from "./goals";
import { isHoliday } from "./holidays";
import { enqueue } from "./jobs";
import { isMailUncertain, mailConfig, sendMail } from "./mail";
import { commitRows, mondayReview, mondayView } from "./monday";
import { commitState, lastWorkDay, removedThisWeek, sessionDay } from "./monday-rules";
import { weekClose } from "./my-close";
import { bogotaTime } from "./outlook";
import { appUrl, buildPanorama, isSamplePerson } from "./panorama";
import { WORK_ROLES } from "./permissions";
import { eveningMailOn } from "./sales-insight";
import { buildWeek } from "./week";
import { iso, weekStartOf } from "./week-rules";
import {
  WEEK_MAIL, WEEK_MAIL_KEY, WEEK_MAIL_OWN, companyMoment, freezeWeekMail, mayTrySend, readFrozenWeekMail, readWeekMailSettings, sendState, weekMail, weekMailDue, weekMailEmpty, weekMailLate,
  type MailItem, type MailLine, type MonthTarget, type SendState, type WeekMailInput, type WeekMailOut, type WeekMailSettings,
} from "./week-mail-rules";
import type { OutcomeKey } from "./close-rules";

// MI SEMANA POR CORREO (owner, 2026-12-23, Email 1): the database side. One person's week is read from what SOLU
// already keeps — the same reads «Cierre de la semana», «Lunes de prospección» and «Mi panorama» make — and sent
// from the company mailbox. What it says, when it is due and when there is nothing to tell are in
// week-mail-rules.ts. It is internal: no customer ever receives it, and each person receives only their own.
//
// Looking writes nothing: the build never makes a block, a to-do or a record. The only thing kept is the record of
// each send (WeekMailSend), written BEFORE the email leaves, so a person gets it once per week whatever happens.
// That record keeps the week as the email told it, so the person can open it later exactly as it went out.

export type WeekPerson = { id: string; name: string; email: string; lang: Lang; role: Role; workdayMinutes: number; bufferPct: number; createdAt: Date };
const PERSON = { id: true, name: true, email: true, lang: true, role: true, workdayMinutes: true, bufferPct: true, createdAt: true } as const;
export const weekPerson = (id: string) => db.user.findFirst({ where: { id, active: true }, select: PERSON });

/** The mailbox the email goes out from (MAIL_FROM), for the foot and the screen. */
export const weekMailFrom = () => mailConfig().from ?? null;
/** The company's closing hour: the email is due from then on, on each person's last working day of the week. */
export const weekMailHour = async () => (await getFocusPolicy()).value.closeTime;

/** The month's goals of «Mis metas» that count exactly what a row of the week counts. The other rows have none. */
export const TARGET_OF: Partial<Record<OutcomeKey, "NEEDS_CREATED" | "SOLUTIONS_PRESENTED" | "DECISIONS_MOVED" | "ESAGARA_AMOUNT">> = { needs: "NEEDS_CREATED", presentations: "SOLUTIONS_PRESENTED", decisions: "DECISIONS_MOVED", esagara: "ESAGARA_AMOUNT" };

export type BuiltWeekMail = {
  input: WeekMailInput; mail: WeekMailOut;
  /** nothing on record to tell: no email that week */ empty: boolean;
  /** the person's last working day of the week; null = none (away or holidays the whole week): no email */ lastDay: string | null;
};

/** One person's email of a week, as it stands on `day` (a company day). Only reads. */
export async function buildWeekMail(p: WeekPerson, weekStart: Date, day: Date, o: { insteadOfDay?: boolean } = {}): Promise<BuiltWeekMail> {
  const next = addDays(weekStart, 7);
  const awayRows = await db.absenceRecord.findMany({ where: { userId: p.id, status: "APPROVED", startsOn: { lte: addDays(next, 6) }, endsOn: { gte: weekStart } }, select: { status: true, startsOn: true, endsOn: true } });
  const away = (d: Date) => absentOn(awayRows, d);
  const last = lastWorkDay(weekStart, away);
  // The panorama is read once and shared with the week, which needs it for its suggestions.
  const panRead = buildPanorama(p.id, p.lang, day);
  // The week as «Mi semana» reads it, without asking Outlook (meetings are not part of this email) and without
  // making the week's repeating blocks.
  const week = await buildWeek({ ...p, outlookConnectedAt: null }, weekStart, day, { agenda: Promise.resolve({ events: [], error: null }), look: true, panorama: panRead });
  const period = iso(day).slice(0, 7);
  const nextDays = { OR: [{ plannedFor: { gte: next, lt: addDays(next, 7) } }, { scheduledAt: { gte: bogotaTime(next, 0), lt: bogotaTime(addDays(next, 7), 0) } }] };
  const [close, review, view, pan, targetRows, commitments, nextBlocks, visits, rows, leaderReport] = await Promise.all([
    weekClose(p, week, day, p.createdAt),
    mondayReview(p.id, weekStart, day),
    mondayView(p, week, day),
    panRead,
    currentTargets(p.id, period),
    db.developmentCommitment.findMany({ where: { ownerId: p.id, status: "OPEN", dueOn: { lt: addDays(next, 7) } }, orderBy: { dueOn: "asc" }, take: 20, select: { id: true, userId: true, what: true, dueOn: true } }),
    db.task.count({ where: { assigneeId: p.id, status: "OPEN", unplanned: false, ...nextDays } }),
    db.visitPlan.findMany({ where: { ownerId: p.id, status: "PLANNED", plannedAt: { gte: next, lt: addDays(next, 7) } }, orderBy: { plannedAt: "asc" }, take: 5, select: { plannedAt: true, account: { select: { name: true } } } }),
    commitRows(p.id),
    // «Lo que recibe tu líder»: only while the team's weekly report is on and someone receives this person's.
    import("./week-report").then((m) => m.leaderReportFor(p.id, iso(weekStart))).catch(() => null),
  ]);

  // The month's goals: only where «Mis metas» has one, with what the month has so far by the same count.
  const wanted = (Object.entries(TARGET_OF) as [OutcomeKey, string][]).map(([k, metric]) => ({ k, row: targetRows.find((r) => r.metric === metric && Number(r.target) > 0) })).filter((x) => x.row);
  let targets: WeekMailInput["targets"] = null;
  if (wanted.length) {
    const actual = (await goalActuals(p.id, period)).values;
    targets = { month: period, rows: Object.fromEntries(wanted.map((x) => [x.k, { target: Number(x.row!.target), actual: actual[TARGET_OF[x.k]!] } satisfies MonthTarget])) };
  }

  // «Necesita tu atención» and next week's dates come from the panorama: what puts a result at risk or needs care,
  // and what comes. A date of next week that only informs belongs to «La próxima semana».
  const toSunday = Math.round((addDays(weekStart, 6).getTime() - day.getTime()) / 864e5);
  const seen = new Set<string>();
  const lines = (pan?.areas ?? []).flatMap((a) => [...a.care, ...a.coming].map((x) => ({ ...x, own: a.key === "tasks" }))).filter((x) => (seen.has(x.key) ? false : (seen.add(x.key), true)));
  const asItem = (x: (typeof lines)[number]): MailItem => ({ key: x.key, tone: x.tone, lead: [x.who, x.code].filter(Boolean).join(" · "), text: x.text, href: x.href || null, in: x.in, own: x.own });
  const attention = lines.filter((x) => x.tone !== "info" || (x.in != null && x.in <= toSunday)).map(asItem);
  const dates = lines.filter((x) => x.in != null && x.in > toSunday && x.in <= toSunday + 7).map((x) => ({ key: x.key, day: iso(addDays(day, x.in!)), lead: [x.who, x.code].filter(Boolean).join(" · "), text: x.text, href: x.href || null }));

  const line = (l: { refLabel: string; detail: string; href: string }): MailLine => ({ lead: l.refLabel, text: l.detail, href: l.href || null });
  const L = view.lists;
  const c = commitState(rows, next);
  const weekdays = [0, 1, 2, 3, 4].map((k) => addDays(next, k));
  const input: WeekMailInput = {
    week: iso(weekStart), day: iso(day),
    closed: close.closed ? { at: close.closed.at } : null,
    blocks: { planned: close.planned, executed: close.executed, moved: close.moved },
    goals: review.goals.map((g) => ({ text: g.text, progress: g.progress, result: g.result, proposed: g.proposed, canCarry: g.canCarry })),
    session: review.time,
    outcomes: close.outcomes, avg: close.avg, weeksBack: close.weeksBack,
    targets,
    time: { plannedBy: close.plannedBy, realBy: close.realBy, plannedTotal: close.plannedTotal, realTotal: close.realTotal, unplanned: close.unplannedReal },
    attention,
    commitments: commitments.map((k) => ({ id: k.id, what: k.what, due: iso(k.dueOn), href: `/equipo/desarrollo${k.userId === p.id ? "" : `?p=${k.userId}`}#compromisos` })),
    opportunities: {
      quiet: L.quiet.lines.slice(0, WEEK_MAIL.perList).map(line), suppliers: L.suppliers.lines.slice(0, WEEK_MAIL.perList).map(line), prospects: L.prospects.closed ? [] : L.prospects.lines.slice(0, WEEK_MAIL.perList).map(line),
      totals: { quiet: Math.max(L.quiet.total, L.quiet.lines.length), suppliers: L.suppliers.lines.length, prospects: L.prospects.closed ? 0 : L.prospects.lines.length },
    },
    insights: close.insights,
    next: {
      week: iso(next),
      holidays: weekdays.filter((d) => isHoliday(d)).map(iso),
      away: weekdays.filter((d) => !isHoliday(d) && away(d)).map(iso),
      session: c.state === "on" && !removedThisWeek(c.row, next) ? { day: (() => { const d = sessionDay(next, away); return d ? iso(d) : null; })(), minutes: c.row.minutes, startMin: c.row.startMin } : null,
      blocks: nextBlocks,
      visits: visits.filter((v) => v.plannedAt).map((v) => ({ day: iso(v.plannedAt!), who: v.account.name })),
      dates,
    },
    leaderReport,
  };
  return { input, mail: weekMail(input, p, { url: appUrl(), from: weekMailFrom(), insteadOfDay: o.insteadOfDay }), empty: weekMailEmpty(input), lastDay: last ? iso(last) : null };
}

// ---------- The switch, and who stopped their own ----------

export async function getWeekMailSettings(): Promise<{ value: WeekMailSettings; version: number }> {
  const s = await db.marketSetting.findFirst({ where: { key: WEEK_MAIL_KEY }, orderBy: { version: "desc" } });
  return { value: readWeekMailSettings(s?.value), version: s?.version ?? 0 };
}
/** Each change is a new version with who made it; `change` reads the latest value, so two people never undo each other. */
export async function changeWeekMailSettings(change: (s: WeekMailSettings) => WeekMailSettings, byName: string, reason: string) {
  for (let attempt = 0; ; attempt++) {
    const cur = await getWeekMailSettings();
    try {
      await db.marketSetting.create({ data: { key: WEEK_MAIL_KEY, version: cur.version + 1, value: change(cur.value), updatedByName: byName, reason } });
      return;
    } catch (e) { if (attempt >= 2) throw e; }
  }
}

// ---------- Who is due ----------

/** The people whose email of the week is due at this moment: it is turned on, they have not stopped theirs, they
 *  are real people with an address, and today is THEIR last working day of the week, past the closing hour. */
export async function weekMailDueNow(now = new Date()) {
  const s = (await getWeekMailSettings()).value;
  const { day } = companyMoment(now), week = weekStartOf(day);
  const none = { on: s.own, day: iso(day), week: iso(week), due: [] as string[], stopped: 0, notToday: 0, away: 0 };
  if (!s.own) return none;
  const [closeTime, people, awayRows] = await Promise.all([
    weekMailHour(),
    db.user.findMany({ where: { role: { in: WORK_ROLES }, active: true }, orderBy: { name: "asc" }, select: { id: true, email: true } }),
    db.absenceRecord.findMany({ where: { status: "APPROVED", startsOn: { lte: addDays(week, 6) }, endsOn: { gte: week } }, select: { userId: true, status: true, startsOn: true, endsOn: true } }),
  ]);
  const out = { ...none };
  for (const p of people) {
    if (!p.email || isSamplePerson(p.email)) continue;
    if (s.off.includes(p.id)) { out.stopped++; continue; }
    const mine = awayRows.filter((a) => a.userId === p.id);
    const away = (d: Date) => absentOn(mine, d);
    if (weekMailDue(now, closeTime, away)) out.due.push(p.id);
    else if (!lastWorkDay(week, away)) out.away++;
    else out.notToday++;
  }
  return out;
}

/** The people who get the email of the week tonight: the evening email does not go out to them (one email that
 *  day, owner's OK 2026-12-23). Decided by the calendar and the switches alone, never by how a send went. */
export async function weekMailTonight(now = new Date()): Promise<Set<string>> {
  return new Set((await weekMailDueNow(now)).due);
}

// ---------- Sending, once per person and week ----------

type Sender = typeof sendMail;
export type SendOutcome = "sent" | "uncertain" | "failed" | "already" | "empty" | "away" | "stopped" | "off" | "late" | "nobody";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

/**
 * One person's email of one week. Safe to call twice, from two rounds at once or after a restart:
 *  1. the email is built first (a build that fails leaves nothing half done);
 *  2. the send is marked in WeekMailSend BEFORE the email leaves — the unique row is the lock;
 *  3. afterwards the row says how it went: SENT, UNCERTAIN (the mail service did not say) or FAILED.
 * Only a send that clearly failed is tried again, at most three times in all. An uncertain one is never repeated
 * here: Gerencia sees it and decides (`by` = that decision). `send`: the tests' stand-in for the mail service.
 */
export async function sendWeekMail(personId: string, week: string, now = new Date(), o: { send?: Sender; by?: string } = {}): Promise<SendOutcome> {
  if (weekMailLate(week, now)) return "late";
  const weekStart = new Date(`${week}T00:00:00.000Z`);
  const s = (await getWeekMailSettings()).value;
  if (!s.own) return "off";
  if (s.off.includes(personId)) return "stopped";
  const p = await weekPerson(personId);
  if (!p || !p.email || isSamplePerson(p.email) || p.role === "JUNTA") return "nobody";
  const where = { kind_week_userId: { kind: WEEK_MAIL_OWN, week: weekStart, userId: p.id } };
  const row = await db.weekMailSend.findUnique({ where });
  const state: SendState | null = row ? sendState(row, now) : null;
  // Gerencia's decision reopens a send that is uncertain or failed; nothing reopens one that went out.
  const reopen = !!o.by && !!row && (state === "UNCERTAIN" || state === "FAILED");
  if (!reopen && !mayTrySend(row)) return "already";

  const failed = async (e: unknown) => {
    const data = { status: "FAILED", error: errText(e), toAddr: p.email };
    if (row) await db.weekMailSend.updateMany({ where: { id: row.id, updatedAt: row.updatedAt }, data: { ...data, attempts: { increment: 1 } } });
    else await db.weekMailSend.create({ data: { kind: WEEK_MAIL_OWN, week: weekStart, userId: p.id, ...data } }).catch(() => null);
    return "failed" as const;
  };

  let built: BuiltWeekMail, insteadOfDay = false;
  try {
    const dayOff = await getDayMailSettings().then((d) => d.value.off.includes(p.id), () => true);
    insteadOfDay = !dayOff && (await eveningMailOn().catch(() => false));
    built = await buildWeekMail(p, weekStart, companyMoment(now).day, { insteadOfDay });
  } catch (e) {
    console.error("week mail: build failed", errText(e));
    return failed(e);
  }
  if (!built.lastDay) return "away";
  if (built.empty) return "empty";

  // The lock: whoever writes the row first sends. A second round finds it and stops.
  const mark = { status: "SENDING", toAddr: p.email, subject: built.mail.subject.slice(0, 300), error: null, data: freezeWeekMail(built.input, p.lang, insteadOfDay) as unknown as Prisma.InputJsonValue, ...(reopen ? { reviewedByName: o.by, reviewedAt: new Date(), review: "RESENT" } : {}) };
  let id: string;
  if (row) {
    const got = await db.weekMailSend.updateMany({ where: { id: row.id, status: row.status, updatedAt: row.updatedAt }, data: { ...mark, attempts: { increment: 1 } } });
    if (!got.count) return "already";
    id = row.id;
  } else {
    try { id = (await db.weekMailSend.create({ data: { kind: WEEK_MAIL_OWN, week: weekStart, userId: p.id, ...mark }, select: { id: true } })).id; }
    catch { return "already"; }
  }
  try {
    await (o.send ?? sendMail)({ to: { address: p.email, name: p.name }, subject: built.mail.subject, text: built.mail.text, html: built.mail.html, senderName: "SOLU" });
    await db.weekMailSend.update({ where: { id }, data: { status: "SENT", sentAt: new Date() } });
    return "sent";
  } catch (e) {
    const unsure = isMailUncertain(e);
    await db.weekMailSend.update({ where: { id }, data: { status: unsure ? "UNCERTAIN" : "FAILED", error: errText(e) } }).catch(() => null);
    return unsure ? "uncertain" : "failed";
  }
}

/** The worker's round, every working day from the closing hour: one job per person whose email is due today, so a
 *  slow or failing person never holds the rest and the round's 45 seconds are never one person's problem. */
export async function weekMailRound(now = new Date()): Promise<string> {
  const d = await weekMailDueNow(now);
  if (!d.on) return "off";
  let queued = 0;
  for (const id of d.due) if (await enqueue("WEEK_MAIL_ONE", { userId: id, week: d.week }, { dedupeKey: `WEEK_MAIL_ONE@${d.week}:${id}`, maxAttempts: WEEK_MAIL.tries })) queued++;
  const part = (n: number, label: string) => (n ? `, ${label} ${n}` : "");
  return `${d.day}: due ${d.due.length}, queued ${queued}${part(d.notToday, "not their last working day")}${part(d.away, "away all week")}${part(d.stopped, "stopped by the person")}`;
}

/** One person's job. A send that clearly failed throws, so the worker tries again later (2, 4 minutes…). */
export async function weekMailJob(payload: Record<string, unknown>): Promise<string> {
  const userId = String(payload.userId ?? ""), week = String(payload.week ?? "");
  if (!userId || !/^\d{4}-\d{2}-\d{2}$/.test(week)) return "no person or week";
  const r = await sendWeekMail(userId, week);
  if (r === "failed") throw new Error("the email of the week did not go out");
  return r;
}

// ---------- The person's own earlier emails ----------

export type SentWeek = { week: string; sentAt: Date; subject: string | null };

/** The weeks whose email went out to this person and can still be shown, latest first. Only their own. */
export async function myWeekMails(userId: string, take = 8): Promise<SentWeek[]> {
  const rows = await db.weekMailSend.findMany({ where: { kind: WEEK_MAIL_OWN, userId, status: "SENT", sentAt: { not: null } }, orderBy: { week: "desc" }, take: take + 4, select: { week: true, sentAt: true, subject: true, data: true } });
  return rows.filter((r) => readFrozenWeekMail(r.data)).slice(0, take).map((r) => ({ week: iso(r.week), sentAt: r.sentAt!, subject: r.subject }));
}

/** One of the person's own emails exactly as it went out: the week as it was told that day, in that language.
 *  Looked up by the signed-in person's own id, so nobody can open someone else's. Null = no email of that week went
 *  out to them, or what was kept cannot be shown. */
export async function sentWeekMail(p: WeekPerson, week: string): Promise<{ mail: WeekMailOut; sentAt: Date } | null> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) return null;
  const weekStart = new Date(`${week}T00:00:00.000Z`);
  if (Number.isNaN(weekStart.getTime())) return null;
  const row = await db.weekMailSend.findUnique({ where: { kind_week_userId: { kind: WEEK_MAIL_OWN, week: weekStart, userId: p.id } }, select: { status: true, sentAt: true, data: true } });
  const kept = row?.status === "SENT" && row.sentAt ? readFrozenWeekMail(row.data) : null;
  if (!kept || kept.input.week !== week) return null;
  try { return { mail: weekMail(kept.input, { name: p.name, lang: kept.lang }, { url: appUrl(), from: weekMailFrom(), insteadOfDay: kept.insteadOfDay }), sentAt: row!.sentAt! }; }
  catch (e) { console.error("week mail: an email that was kept could not be drawn", errText(e)); return null; }
}

// ---------- What Gerencia sees ----------

export type WeekSend = { id: string; userId: string; name: string; state: SendState; attempts: number; at: Date; error: string | null; reviewedByName: string | null; review: string | null };

/** The record of a week's sends, with how each one reads now. Names only: never the content of anybody's email. */
export async function weekSends(week: Date, now = new Date()): Promise<WeekSend[]> {
  // Never the subject, the address or what the email said: those belong to its recipient alone.
  const rows = await db.weekMailSend.findMany({ where: { kind: WEEK_MAIL_OWN, week }, select: { id: true, userId: true, status: true, attempts: true, updatedAt: true, sentAt: true, error: true, reviewedByName: true, review: true, user: { select: { name: true } } }, orderBy: { user: { name: "asc" } } });
  return rows.map((r) => ({ id: r.id, userId: r.userId, name: r.user.name, state: sendState(r, now), attempts: r.attempts, at: r.sentAt ?? r.updatedAt, error: r.error, reviewedByName: r.reviewedByName, review: r.review }));
}

/** The last time the worker's round queued someone, for the screen. */
export async function lastWeekMailRound() {
  return db.job.findFirst({ where: { kind: "WEEK_MAIL", status: "DONE", result: { contains: "queued" } }, orderBy: { doneAt: "desc" }, select: { doneAt: true, result: true } });
}
