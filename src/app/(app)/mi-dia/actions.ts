"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { valueKindOf } from "@/lib/goal-rules";
import { requireUser, type SessionUser } from "@/lib/auth";
import { assertCanEdit } from "@/lib/permissions";
import { addDays, today } from "@/lib/domain";
import { refreshApp } from "@/lib/revalidate";
import { bogotaInput, createEvent, deleteEvent, hhmm } from "@/lib/outlook";
import { outlookErrorCode, placeTasksInOutlook, taskEventContent } from "@/lib/outlook-sync";
import { iso, weekStartOf } from "@/lib/week-rules";
import { delegateSuggestion, markSuggestion, scheduleSuggestion } from "../mi-plan/actions";

// Everything a negotiator needs to act from Mi Día without leaving it:
// done → what's next, postpone, schedule (first free slot or a chosen time), wait,
// log what happened, and answer what Mi semana suggests for today. Today's blocks are worked from «Tu día»
// (DayBoard), with the same actions Mi semana uses.

// The same quick actions are used inside the Journey Workspace: a hidden "back" field brings the person back there.
const backBase = (fd?: FormData) => {
  const b = fd ? String(fd.get("back") ?? "") : "";
  return /^\/deals\/[A-Za-z0-9_-]+(\?tab=[a-z]+)?$/.test(b) || /^\/comunicacion(\?t=[A-Za-z0-9_-]+)?$/.test(b) ? b : "/mi-dia";
};
const withQs = (base: string, qs: string) => `${base}${base.includes("?") ? "&" : "?"}${qs}`;
const back = (msg: string, extra = "", fd?: FormData) => redirect(withQs(backBase(fd), `ok=${encodeURIComponent(msg)}${extra}`));
const loc = (u: SessionUser) => (u.lang === "ES" ? "es-CO" : "en-US");
const day = (s: FormDataEntryValue | null) => (s && String(s) ? new Date(`${String(s)}T00:00:00Z`) : null);

async function editable(dealId: string) {
  const user = await requireUser();
  const deal = await db.deal.findUniqueOrThrow({ where: { id: dealId } });
  assertCanEdit(user, deal.ownerId);
  return { user, deal };
}

/** "Agendar en Outlook": the next move goes into the first free 30-minute gap. */
export async function scheduleMove(dealId: string, title: string, formData?: FormData) {
  const { user, deal } = await editable(dealId);
  if (!user.outlookConnectedAt) redirect("/profile?cal=connect");
  let task = await db.task.findFirst({ where: { dealId, assigneeId: user.id, status: "OPEN", title } });
  task ??= await db.task.create({
    data: { title, dealId, accountId: deal.accountId, assigneeId: user.id, dueDate: deal.nextMoveDate ?? today(), estimateMinutes: 30, plannedFor: today() },
  });
  if (task.outlookEventId && task.scheduledAt) back("agendado", `&t=${encodeURIComponent(hhmm(task.scheduledAt, loc(user)))}`, formData);

  const base = backBase(formData);
  let target = base;
  try {
    const placed = await placeTasksInOutlook(user, [task.id]);
    target = placed.length ? withQs(base, `ok=agendado&t=${encodeURIComponent(hhmm(placed[0].start, loc(user)))}`) : withQs(base, "cal=FULL");
  } catch (e) {
    target = withQs(base, `cal=${outlookErrorCode(e)}`);
  }
  refreshApp();
  redirect(target);
}

/** Reserve time at a chosen date/hour (with or without a Journey). Goes to Outlook when connected. */
export async function reserveTime(formData: FormData) {
  const user = await requireUser();
  const f = z
    .object({
      title: z.string().trim().min(1).max(200),
      date: z.string().min(10),
      time: z.string().min(4),
      minutes: z.coerce.number().int().min(5).max(480),
      dealId: z.string().optional(),
    })
    .parse(Object.fromEntries(formData));
  let accountId: string | null = null;
  let dealId: string | null = null;
  let dealCode: string | null = null;
  if (f.dealId) {
    const { deal } = await editable(f.dealId);
    dealId = deal.id;
    accountId = deal.accountId;
    dealCode = deal.code;
  }
  const start = bogotaInput(f.date, f.time);
  const planned = new Date(`${f.date}T00:00:00Z`);
  const task = await db.task.create({
    data: { title: f.title, dealId, accountId, assigneeId: user.id, dueDate: planned, plannedFor: planned, estimateMinutes: f.minutes, scheduledAt: start },
  });
  let extra = "";
  if (user.outlookConnectedAt) {
    try {
      const content = await taskEventContent(user, task.id);
      const ev = await createEvent(user.email, {
        subject: content.subject,
        start,
        minutes: f.minutes,
        body: "Bloque reservado desde Mi Día.",
        html: content.html,
        link: content.link,
        transactionId: `solu-task-${task.id}`,
      });
      await db.task.update({ where: { id: task.id }, data: { outlookEventId: ev.id } });
    } catch (e) {
      extra = `&cal=${outlookErrorCode(e)}`;
    }
  }
  refreshApp();
  back("reservado", `&t=${encodeURIComponent(hhmm(start, loc(user)))}${extra}`, formData);
}

/** Schedule a Journey move at a chosen time (instead of the first free slot). */
export async function scheduleMoveAt(dealId: string, title: string, formData: FormData) {
  const fd = new FormData();
  fd.set("title", title);
  fd.set("dealId", dealId);
  for (const k of ["date", "time", "minutes", "back"]) fd.set(k, String(formData.get(k) ?? ""));
  // Replace an earlier open block for the same move so it isn't duplicated.
  const user = await requireUser();
  const old = await db.task.findMany({ where: { dealId, assigneeId: user.id, status: "OPEN", title } });
  for (const tk of old) {
    if (tk.outlookEventId && user.outlookConnectedAt) await deleteEvent(user.email, tk.outlookEventId).catch(() => {});
    await db.task.delete({ where: { id: tk.id } });
  }
  return reserveTime(fd);
}

/** Done → what's next: logs the finished move and sets the next move or a controlled wait in one step. */
export async function doneAndNext(dealId: string, formData: FormData) {
  const { user, deal } = await editable(dealId);
  const note = String(formData.get("note") ?? "").trim();
  const nextMove = String(formData.get("nextMove") ?? "").trim();
  const waitingFor = String(formData.get("waitingFor") ?? "").trim();
  const nextDate = day(formData.get("nextDate"));
  const finished = deal.nextMove ?? (deal.waitingFor ? `Llegó: ${deal.waitingFor}` : "Movimiento hecho");
  await db.activity.create({ data: { type: "NOTE", subject: `✓ ${finished}`, body: note || null, userId: user.id, accountId: deal.accountId, dealId } });
  await db.task.updateMany({ where: { dealId, assigneeId: user.id, status: "OPEN", title: finished }, data: { status: "DONE", completedAt: new Date() } });
  if (waitingFor) {
    await db.deal.update({ where: { id: dealId }, data: { waitingFor, waitingUntil: nextDate ?? addDays(today(), 3), nextMove: null, nextMoveDate: null } });
  } else {
    await db.deal.update({ where: { id: dealId }, data: { nextMove: nextMove || null, nextMoveDate: nextMove ? nextDate ?? today() : null, waitingFor: null, waitingUntil: null } });
  }
  refreshApp();
  back(waitingFor ? "espera" : nextMove ? "siguiente" : "hecho", "", formData);
}

/** Define what's next on a Journey that has nothing defined (no "done" logged). */
export async function defineNext(dealId: string, formData: FormData) {
  await editable(dealId);
  const nextMove = String(formData.get("nextMove") ?? "").trim();
  const waitingFor = String(formData.get("waitingFor") ?? "").trim();
  const date = day(formData.get("nextDate"));
  if (waitingFor) await db.deal.update({ where: { id: dealId }, data: { waitingFor, waitingUntil: date ?? addDays(today(), 3), nextMove: null, nextMoveDate: null } });
  else if (nextMove) await db.deal.update({ where: { id: dealId }, data: { nextMove, nextMoveDate: date ?? today(), waitingFor: null, waitingUntil: null } });
  else back("sin-dato", "", formData);
  refreshApp();
  back(waitingFor ? "espera" : "siguiente", "", formData);
}

/** Postpone the move (or the wait) to another day. */
export async function postpone(dealId: string, formData: FormData) {
  const { deal } = await editable(dealId);
  const days = Number(formData.get("days") || 0);
  const to = days > 0 ? addDays(today(), days) : day(formData.get("date"));
  if (!to) back("sin-fecha", "", formData);
  if (deal.waitingFor) await db.deal.update({ where: { id: dealId }, data: { waitingUntil: to } });
  else await db.deal.update({ where: { id: dealId }, data: { nextMoveDate: to } });
  refreshApp();
  back("pospuesto", `&d=${to!.toISOString().slice(0, 10)}`, formData);
}

/** Log what happened (call, email, meeting, note) without leaving Mi Día. */
export async function logHappened(dealId: string, formData: FormData) {
  const { user, deal } = await editable(dealId);
  const type = z.enum(["CALL", "MEETING", "EMAIL", "NOTE"]).parse(formData.get("type") ?? "NOTE");
  const subject = z.string().trim().min(1).max(200).parse(formData.get("subject"));
  const phase = String(formData.get("phase") ?? "") || null;
  const source = String(formData.get("source") ?? "").trim().slice(0, 200) || null;
  const uncertain = formData.get("uncertain") === "1";
  const when = day(formData.get("occurredAt"));
  const valueKind = valueKindOf(formData.get("valueKind"));
  await db.activity.create({
    data: { type, subject, userId: user.id, accountId: deal.accountId, contactId: deal.contactId, dealId, phase, source, uncertain, valueKind, ...(when ? { occurredAt: when } : {}) },
  });
  refreshApp();
  back("registrado", "", formData);
}

/** New payment promise straight from the card. */
export async function newPromise(invoiceId: string, formData: FormData) {
  const user = await requireUser();
  const inv = await db.invoice.findUniqueOrThrow({ where: { id: invoiceId }, include: { deal: { select: { ownerId: true } } } });
  if (inv.deal) assertCanEdit(user, inv.deal.ownerId);
  const f = z.object({ promisedFor: z.string().min(10), promisedBy: z.string().trim().min(1).max(200), source: z.string().trim().min(1).max(500) }).parse(Object.fromEntries(formData));
  await db.paymentPromise.create({ data: { invoiceId, promisedFor: new Date(`${f.promisedFor}T00:00:00Z`), promisedBy: f.promisedBy, source: f.source, recordedById: user.id } });
  refreshApp();
  back("promesa", "", formData);
}

// ---------- Tus asuntos de hoy: what Mi semana suggests, answered without leaving Hoy ----------

const thisWeek = () => iso(weekStartOf(today()));
const hh = (min: number | null) => (min == null ? "" : `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`);

/** «Agendar»: the matter becomes a block in the first free gap: today when today still has one, otherwise the next
 *  day with room (this week, then the next). The answer says where it landed. */
export async function matterSchedule(key: string) {
  const now = today();
  let r = await scheduleSuggestion(key, thisWeek());
  if (!r.ok && r.code === "full") r = await scheduleSuggestion(key, iso(addDays(weekStartOf(now), 7)));
  if (r.ok && r.at) redirect(`/mi-dia?ok=${r.at.day === iso(now) ? "asunto-hoy" : "asunto-agendado"}&d=${r.at.day}&t=${encodeURIComponent(hh(r.at.start))}${r.cal ? `&cal=${r.cal}` : ""}`);
  redirect(`/mi-dia?ok=${r.code === "full" ? "asunto-sin-espacio" : "asunto-ya-no"}`);
}

/** «Posponer»: it comes back by itself on the day chosen. */
export async function matterSnooze(key: string, tone: string, formData: FormData) {
  const days = Number(formData.get("days") || 0);
  const until = days > 0 ? iso(addDays(today(), days)) : String(formData.get("until") ?? "");
  const r = await markSuggestion(key, "SNOOZED", tone, until);
  redirect(r.ok ? `/mi-dia?ok=asunto-pospuesto&d=${until}` : "/mi-dia?ok=sin-fecha");
}

/** «No requiere acción»: it stays out unless the matter becomes more serious. */
export async function matterDismiss(key: string, tone: string) {
  const r = await markSuggestion(key, "DISMISSED", tone);
  redirect(`/mi-dia?ok=${r.ok ? "asunto-sin-accion" : "asunto-ya-no"}`);
}

/** «Delegar»: the other person gets it as a to-do, with the fact, the link and who handed it over. */
export async function matterDelegate(key: string, formData: FormData) {
  const r = await delegateSuggestion(key, thisWeek(), String(formData.get("to") ?? ""));
  redirect(`/mi-dia?ok=${r.ok ? "asunto-delegado" : r.code === "gone" ? "asunto-ya-no" : "asunto-sin-persona"}`);
}
