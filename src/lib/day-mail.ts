import type { Lang } from "@prisma/client";
import { db } from "./db";
import { today } from "./domain";
import { dayView } from "./day";
import { DAY_MAIL_KEY, dayMail, dayMailDue, dayMailEmpty, readDayMailSettings, type DayMailInput, type DayMailOut, type DayMailSettings } from "./day-mail-rules";
import { getFocusPolicy } from "./focus";
import { isMailUncertain, mailConfig, sendMail } from "./mail";
import { dayClose } from "./my-close";
import { appUrl, isSamplePerson } from "./panorama";
import { WORK_ROLES } from "./permissions";
import { usdMoney } from "./sales-budget-rules";
import { buildInsight, computeInsight, eveningMailOn, insightOfToday, localDay, type InsightPayload } from "./sales-insight";
import { buildWeek } from "./week";
import { iso, weekStartOf } from "./week-rules";

// CORREO DE LA TARDE (owner, 2026-12-23): the email each person gets at the closing hour of a working day. This file
// reads it from what SOLU already keeps (the same reads «Mi cierre de hoy» and the day's priorities use) and sends it
// from the company mailbox. How it reads, when it is due and when there is nothing to tell are in day-mail-rules.ts.
// It is internal: no customer ever receives it, and each person receives only their own.

export type MailPerson = { id: string; name: string; email: string; lang: Lang; workdayMinutes: number; bufferPct: number };
const PERSON = { id: true, name: true, email: true, lang: true, workdayMinutes: true, bufferPct: true } as const;
export const mailPerson = (id: string) => db.user.findUnique({ where: { id }, select: PERSON });

/** The mailbox the email goes out from (MAIL_FROM), for the foot and the screen. */
export const dayMailFrom = () => mailConfig().from ?? null;

export type BuiltDayMail = {
  input: DayMailInput; mail: DayMailOut;
  /** nothing on record to tell: no email that day */ empty: boolean;
  /** an approved absence covers the day: no email */ away: boolean;
  /** the day's priorities row, when they were kept (the round marks it as sent) */ insightId: string | null;
};

/**
 * One person's email for today. `how`:
 *  - "round": the worker's send. The day's priorities are worked out again (with the AI when the company has it) and kept.
 *  - "look": the screen and «Enviármelo ahora». Nothing is kept and the AI is not asked: the priorities already
 *    prepared today are used, otherwise SOLU's own rules.
 */
export async function buildDayMail(p: MailPerson, how: "round" | "look", now = new Date()): Promise<BuiltDayMail> {
  const day = today();
  // The week as «Hoy» reads it, without asking Outlook: meetings are not part of this email.
  const week = await buildWeek({ ...p, outlookConnectedAt: null }, weekStartOf(day), day, { agenda: Promise.resolve({ events: [], error: null }) }).catch((e) => { console.error("day mail: week failed", e); return null; });
  const view = week ? dayView(week) : null;
  const close = week && view ? await dayClose(p, week, view, (v) => usdMoney(v)).catch((e) => { console.error("day mail: close failed", e); return null; }) : null;

  let payload: InsightPayload | null = null, insightId: string | null = null;
  try {
    if (how === "round") { const r = await buildInsight(p, now); payload = r.payload; insightId = r.row.id; }
    else payload = (await insightOfToday(p.id, now))?.payload ?? (await computeInsight(p, now, false));
  } catch (e) { console.error("day mail: priorities failed", e); }

  const input: DayMailInput = { day: iso(day), close, budget: payload };
  return { input, mail: dayMail(input, p, { url: appUrl(), from: dayMailFrom() }), empty: dayMailEmpty(input), away: view?.off === "absence", insightId };
}

// ---------- Who stopped their own email ----------

export async function getDayMailSettings(): Promise<{ value: DayMailSettings; version: number }> {
  const s = await db.marketSetting.findFirst({ where: { key: DAY_MAIL_KEY }, orderBy: { version: "desc" } });
  return { value: readDayMailSettings(s?.value), version: s?.version ?? 0 };
}
/** Each change is a new version with who made it; `change` reads the latest value, so two people never undo each other. */
export async function changeDayMailSettings(change: (s: DayMailSettings) => DayMailSettings, byName: string, reason: string) {
  for (let attempt = 0; ; attempt++) {
    const cur = await getDayMailSettings();
    try {
      await db.marketSetting.create({ data: { key: DAY_MAIL_KEY, version: cur.version + 1, value: change(cur.value), updatedByName: byName, reason } });
      return;
    } catch (e) { if (attempt >= 2) throw e; }
  }
}

// ---------- The worker's round ----------

/** The company's closing hour: the email is due from then on. */
export const dayMailHour = async () => (await getFocusPolicy()).value.closeTime;

/**
 * The evening round: one email per person who works in SOLU and has something to tell today. Off until Gerencia or
 * Dirección Comercial turn it on. Each person gets it once per day: the day is marked before sending, so an email
 * that may have gone out is never sent again; only a send that clearly failed frees the mark. One person failing
 * never stops the rest. On a person's last working day of the week the email of their week goes out instead of this
 * one, when that one is turned on and they have not stopped it: one email that day (owner's OK, 2026-12-23).
 */
export async function dayMailRound(now = new Date()): Promise<string> {
  if (!(await eveningMailOn())) return "off";
  const day = dayMailDue(now, await dayMailHour());
  if (!day || day !== localDay(now)) return "nothing due now";
  const off = new Set((await getDayMailSettings()).value.off);
  // week-mail.ts reads this file's settings, so it is loaded here and not at the top.
  const weekly = await import("./week-mail").then((m) => m.weekMailTonight(now)).catch((e) => { console.error("day mail: could not read who gets the email of the week", e instanceof Error ? e.message : e); return new Set<string>(); });
  const people = await db.user.findMany({ where: { role: { in: WORK_ROLES }, active: true }, orderBy: { name: "asc" }, select: PERSON });
  let sent = 0, quiet = 0, away = 0, stopped = 0, failed = 0, unsure = 0, week = 0;
  for (const p of people) {
    if (!p.email || isSamplePerson(p.email)) continue;
    if (off.has(p.id)) { stopped++; continue; }
    if (weekly.has(p.id)) { week++; continue; }
    try {
      const had = await db.salesInsight.findUnique({ where: { userId_day: { userId: p.id, day } }, select: { mailedAt: true } });
      if (had?.mailedAt) continue;
      const b = await buildDayMail(p, "round", now);
      if (b.away) { away++; continue; }
      if (b.empty) { quiet++; continue; }
      // Without the day's row there is nowhere to note that it went out: better no email than one that could repeat.
      if (!b.insightId) throw new Error("the day's priorities could not be kept");
      await db.salesInsight.update({ where: { id: b.insightId }, data: { mailedAt: new Date() } });
      try {
        await sendMail({ to: { address: p.email, name: p.name }, subject: b.mail.subject, text: b.mail.text, html: b.mail.html, senderName: "SOLU" });
        sent++;
      } catch (e) {
        if (isMailUncertain(e)) { unsure++; continue; }
        await db.salesInsight.update({ where: { id: b.insightId }, data: { mailedAt: null } });
        throw e;
      }
    } catch (e) { failed++; console.error("day mail: one person failed", e instanceof Error ? e.message : e); }
  }
  const part = (n: number, label: string) => (n ? `, ${label} ${n}` : "");
  return `${day}: sent ${sent}${part(quiet, "nothing to tell")}${part(away, "away")}${part(stopped, "stopped by the person")}${part(week, "email of the week instead")}${part(unsure, "uncertain")}${part(failed, "failed")}`;
}

/** The last time the worker sent the round, for the screen. */
export async function lastDayMailRound() {
  return db.job.findFirst({ where: { kind: "BUDGET_EVENING", status: "DONE", result: { contains: "sent" } }, orderBy: { doneAt: "desc" }, select: { doneAt: true, result: true } });
}
