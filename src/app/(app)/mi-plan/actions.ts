"use server";

import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser, type SessionUser } from "@/lib/auth";
import { canEdit } from "@/lib/permissions";
import { addDays, today } from "@/lib/domain";
import { isWorkingDay } from "@/lib/holidays";
import { refreshApp } from "@/lib/revalidate";
import { bogotaTime, createEvent, deleteEvent, moveEvent } from "@/lib/outlook";
import { outlookErrorCode, placeTasksInOutlook, taskEventContent } from "@/lib/outlook-sync";
import { buildWeek, ensureSeries, placeInWeek } from "@/lib/week";
import { activityOf, clampMinutes, dayOf, isFamily, iso, minutesOf, parseWeek, snap, weekdayOf, weekStartOf, type Family } from "@/lib/week-rules";

// MI SEMANA: what each button does. A work block is a to-do with time, so everything here writes Task; the
// calendar in Outlook follows when the person connected it, and a failure there never loses the block.

/** What a button answers to the screen: a line to show, and (when Outlook did not follow) why. */
export type Done = { ok: boolean; msg: string; cal?: string };
const es = (u: SessionUser) => u.lang === "ES";
const say = (u: SessionUser, a: string, b: string) => (es(u) ? a : b);
const isDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(dayOf(s).getTime());
const dayText = (u: SessionUser, day: string) => new Intl.DateTimeFormat(es(u) ? "es-CO" : "en-US", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }).format(dayOf(day));
const hour = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

async function ownBlock(taskId: string) {
  const user = await requireUser();
  const task = await db.task.findFirst({ where: { id: taskId, assigneeId: user.id } });
  return { user, task };
}

/** Outlook follows the block: created, moved or taken out with it. Never throws: the block is already saved. */
async function follow(user: SessionUser, task: { id: string; outlookEventId: string | null }, start: Date | null, minutes: number): Promise<string | undefined> {
  if (!user.outlookConnectedAt) return undefined;
  try {
    if (!start) {
      if (task.outlookEventId) { await deleteEvent(user.email, task.outlookEventId); await db.task.update({ where: { id: task.id }, data: { outlookEventId: null } }); }
      return undefined;
    }
    const content = await taskEventContent(user, task.id);
    if (task.outlookEventId) { await moveEvent(user.email, task.outlookEventId, start, minutes, content); return undefined; }
    const ev = await createEvent(user.email, { subject: content.subject, start, minutes, body: "Bloque reservado desde Mi semana.", html: content.html, link: content.link, transactionId: `solu-task-${task.id}-${start.getTime()}` });
    await db.task.update({ where: { id: task.id }, data: { outlookEventId: ev.id } });
    return undefined;
  } catch (e) {
    return outlookErrorCode(e);
  }
}
async function unfollow(user: SessionUser, eventId: string | null) {
  if (eventId && user.outlookConnectedAt) await deleteEvent(user.email, eventId).catch(() => {});
}

const placeSchema = z.object({ day: z.string().refine(isDay), start: z.number().int().min(0).max(24 * 60 - 15).nullable(), minutes: z.number() });

/** Drag, resize or the hour boxes of a block: its day, its hour (none = on the day, no hour yet) and how long. */
export async function placeBlock(taskId: string, day: string, start: number | null, minutes: number): Promise<Done> {
  const { user, task } = await ownBlock(taskId);
  if (!task) return { ok: false, msg: say(user, "Ese bloque ya no está en tu semana.", "That block is no longer in your week.") };
  const f = placeSchema.safeParse({ day, start: start == null ? null : snap(start), minutes });
  if (!f.success) return { ok: false, msg: say(user, "No pude leer el día o la hora.", "I could not read the day or the hour.") };
  const mins = clampMinutes(f.data.minutes);
  const at = f.data.start == null ? null : bogotaTime(dayOf(f.data.day), Math.min(f.data.start, 24 * 60 - mins));
  await db.task.update({ where: { id: task.id }, data: { plannedFor: dayOf(f.data.day), scheduledAt: at, estimateMinutes: mins } });
  const cal = await follow(user, task, at, mins);
  refreshApp();
  return { ok: true, cal, msg: at ? say(user, `Quedó el ${dayText(user, f.data.day)} a las ${hour(snap(f.data.start!))}.`, `Set for ${dayText(user, f.data.day)} at ${hour(snap(f.data.start!))}.`) : say(user, `Quedó para el ${dayText(user, f.data.day)}, sin hora.`, `Set for ${dayText(user, f.data.day)}, with no hour.`) };
}

const blockSchema = z.object({
  title: z.string().trim().min(1).max(200),
  family: z.string().optional(),
  activity: z.string().optional(),
  purpose: z.string().trim().max(500).optional(),
  day: z.string().refine(isDay),
  time: z.string().optional(),
  minutes: z.coerce.number(),
  /** «Relacionado con»: the code of a Need, the name of a customer, or any short text */
  link: z.string().trim().max(160).optional(),
  /** 1 = Monday … 7: the block repeats every week on these days */
  repeat: z.array(z.number().int().min(1).max(7)).optional(),
});
export type BlockInput = z.input<typeof blockSchema>;

/** What a block is tied to, from what the person wrote: one of their Needs by its code, one of their customers by
 *  its name; anything else stays as a note on the block. Nothing is refused. */
async function tie(user: SessionUser, link: string | undefined) {
  const text = (link ?? "").trim();
  if (!text) return {};
  const code = /^[A-Z]{1,3}-\d{4}-\d{3,}/.exec(text)?.[0];
  if (code) {
    const deal = await db.deal.findFirst({ where: { code }, select: { id: true, accountId: true, ownerId: true } });
    if (deal && canEdit(user, deal.ownerId)) return { dealId: deal.id, accountId: deal.accountId };
  }
  const account = await db.account.findFirst({ where: { name: { equals: text.split(" · ")[0], mode: "insensitive" } }, select: { id: true } });
  if (account) return { accountId: account.id };
  return { refLabel: text };
}

/** «+ Bloque»: a new block; with days to repeat, a weekly series (and this week's blocks of it). */
export async function addBlock(input: BlockInput): Promise<Done> {
  const user = await requireUser();
  const f = blockSchema.safeParse(input);
  if (!f.success) return { ok: false, msg: say(user, "Falta el nombre del bloque.", "The block needs a name.") };
  const v = f.data;
  const family: Family | null = isFamily(v.family) ? v.family : activityOf(v.activity)?.family ?? null;
  const activity = activityOf(v.activity)?.key ?? null;
  const minutes = clampMinutes(v.minutes);
  const start = minutesOf(v.time);
  const day = dayOf(v.day);
  if (v.repeat?.length) {
    if (start == null) return { ok: false, msg: say(user, "Un bloque que se repite necesita una hora.", "A block that repeats needs an hour.") };
    if (!family) return { ok: false, msg: say(user, "Elige la familia del bloque que se repite.", "Choose the family of the block that repeats.") };
    const now = today();
    await db.workSeries.create({ data: { userId: user.id, title: v.title, family, activity, weekdays: [...new Set(v.repeat)].sort(), startMin: start, minutes, startsOn: weekStartOf(day) < now ? now : weekStartOf(day) } });
    await ensureSeries(user, weekStartOf(day), now);
    refreshApp();
    return { ok: true, msg: say(user, "Listo: el bloque se repite cada semana. Lo ves abajo, en «Bloques que se repiten».", "Done: the block repeats every week. You can see it below, under \"Blocks that repeat\".") };
  }
  const tied = await tie(user, v.link);
  const at = start == null ? null : bogotaTime(day, start);
  const task = await db.task.create({ data: { title: v.title, family, activity, purpose: v.purpose || null, assigneeId: user.id, dueDate: day, plannedFor: day, scheduledAt: at, estimateMinutes: minutes, ...tied } });
  const cal = await follow(user, { id: task.id, outlookEventId: null }, at, minutes);
  refreshApp();
  return { ok: true, cal, msg: say(user, `Bloque agendado el ${dayText(user, v.day)}${start == null ? "" : ` a las ${hour(start)}`}.`, `Block scheduled for ${dayText(user, v.day)}${start == null ? "" : ` at ${hour(start)}`}.`) };
}

const editSchema = z.object({ title: z.string().trim().min(1).max(200), family: z.string().optional(), activity: z.string().optional(), purpose: z.string().trim().max(500).optional(), day: z.string().refine(isDay), time: z.string().optional(), minutes: z.coerce.number() });
export type EditInput = z.input<typeof editSchema>;

/** The block's own card: name, family, activity, what it is for, day, hour and duration. Only this block changes. */
export async function editBlock(taskId: string, input: EditInput): Promise<Done> {
  const { user, task } = await ownBlock(taskId);
  if (!task) return { ok: false, msg: say(user, "Ese bloque ya no está en tu semana.", "That block is no longer in your week.") };
  const f = editSchema.safeParse(input);
  if (!f.success) return { ok: false, msg: say(user, "Falta el nombre del bloque.", "The block needs a name.") };
  const v = f.data;
  const minutes = clampMinutes(v.minutes);
  const start = minutesOf(v.time);
  const at = start == null ? null : bogotaTime(dayOf(v.day), start);
  const activity = activityOf(v.activity)?.key ?? null;
  await db.task.update({ where: { id: task.id }, data: { title: v.title, family: isFamily(v.family) ? v.family : activityOf(activity)?.family ?? null, activity, purpose: v.purpose || null, plannedFor: dayOf(v.day), scheduledAt: at, estimateMinutes: minutes } });
  const cal = await follow(user, task, at, minutes);
  refreshApp();
  return { ok: true, cal, msg: say(user, "Bloque guardado.", "Block saved.") };
}

/** One click on the family of a block SOLU could not place. */
export async function setFamily(taskId: string, family: string): Promise<Done> {
  const { user, task } = await ownBlock(taskId);
  if (!task || !isFamily(family)) return { ok: false, msg: say(user, "No pude guardar la familia.", "I could not save the family.") };
  await db.task.update({ where: { id: task.id }, data: { family } });
  refreshApp();
  return { ok: true, msg: say(user, "Familia guardada.", "Family saved.") };
}

export async function finishBlock(taskId: string, done: boolean): Promise<Done> {
  const { user, task } = await ownBlock(taskId);
  if (!task) return { ok: false, msg: say(user, "Ese bloque ya no está en tu semana.", "That block is no longer in your week.") };
  await db.task.update({ where: { id: task.id }, data: { status: done ? "DONE" : "OPEN", completedAt: done ? new Date() : null } });
  refreshApp();
  return { ok: true, msg: done ? say(user, "Bloque hecho.", "Block done.") : say(user, "Bloque abierto de nuevo.", "Block open again.") };
}

/** «Quitar de la semana»: the to-do stays in Pendientes without time. «Borrar»: it is gone. A block of a weekly
 *  series is taken out for that week only, either way. */
export async function removeBlock(taskId: string, how: "unplan" | "delete"): Promise<Done> {
  const { user, task } = await ownBlock(taskId);
  if (!task) return { ok: false, msg: say(user, "Ese bloque ya no está en tu semana.", "That block is no longer in your week.") };
  await unfollow(user, task.outlookEventId);
  if (task.seriesId && task.seriesDay) {
    await db.$transaction([
      db.workSeries.update({ where: { id: task.seriesId }, data: { skipped: { push: task.seriesDay } } }),
      db.task.delete({ where: { id: task.id } }),
    ]);
    refreshApp();
    return { ok: true, msg: say(user, "Quitado solo de esta semana. La próxima semana vuelve a aparecer.", "Taken out for this week only. It comes back next week.") };
  }
  if (how === "delete") await db.task.delete({ where: { id: task.id } });
  else await db.task.update({ where: { id: task.id }, data: { plannedFor: null, scheduledAt: null, outlookEventId: null } });
  refreshApp();
  return { ok: true, msg: how === "delete" ? say(user, "Bloque borrado.", "Block deleted.") : say(user, "Quitado de la semana. Sigue en tus pendientes, sin tiempo reservado.", "Taken out of the week. It stays in your to-dos, with no time reserved.") };
}

/** «Llevar a la próxima semana»: same weekday and hour, seven days later (the next working day if that one is not). */
export async function toNextWeek(taskId: string): Promise<Done> {
  const { user, task } = await ownBlock(taskId);
  if (!task || !task.plannedFor) return { ok: false, msg: say(user, "Ese bloque ya no está en tu semana.", "That block is no longer in your week.") };
  let day = addDays(task.plannedFor, 7), shift = 7;
  while (!isWorkingDay(day) && shift < 14) { day = addDays(day, 1); shift++; }
  const at = task.scheduledAt ? addDays(task.scheduledAt, shift) : null;
  await db.task.update({ where: { id: task.id }, data: { plannedFor: day, scheduledAt: at } });
  const cal = await follow(user, task, at, task.estimateMinutes ?? 30);
  refreshApp();
  return { ok: true, cal, msg: say(user, `Quedó para el ${dayText(user, iso(day))}.`, `Moved to ${dayText(user, iso(day))}.`) };
}

async function teammate(user: SessionUser, toId: string) {
  return db.user.findFirst({ where: { id: toId, active: true, role: { not: "JUNTA" }, NOT: { id: user.id } }, select: { id: true, name: true } });
}

/** «Delegar» a block: it becomes the other person's to-do, with no time (their week is theirs to plan) and with
 *  the name of who handed it over. */
export async function delegateBlock(taskId: string, toId: string): Promise<Done> {
  const { user, task } = await ownBlock(taskId);
  const to = await teammate(user, toId);
  if (!task || !to) return { ok: false, msg: say(user, "Elige a quién se lo pasas.", "Choose who you hand it to.") };
  await unfollow(user, task.outlookEventId);
  await db.task.update({ where: { id: task.id }, data: { assigneeId: to.id, plannedFor: null, scheduledAt: null, outlookEventId: null, seriesId: null, seriesDay: null, delegatedByName: user.name } });
  refreshApp();
  return { ok: true, msg: say(user, `Listo: ahora lo tiene ${to.name}. Lo verá entre lo que SOLU le sugiere, con tu nombre.`, `Done: ${to.name} has it now. They will see it among SOLU's suggestions, with your name.`) };
}

// ---------- What SOLU suggests ----------

const weekOf = (w: string) => parseWeek(w, today());
async function mySuggestion(user: SessionUser, key: string, w: string) {
  const week = await buildWeek(user, weekOf(w));
  return { week, s: week.suggestions.find((x) => x.key === key) ?? null };
}

async function makeBlock(user: SessionUser, s: NonNullable<Awaited<ReturnType<typeof mySuggestion>>["s"]>, at: { day: string; start: number }, minutes: number) {
  const day = dayOf(at.day), when = bogotaTime(day, at.start);
  if (s.taskId) {
    const task = await db.task.findFirst({ where: { id: s.taskId, assigneeId: user.id } });
    if (!task) return null;
    await db.task.update({ where: { id: task.id }, data: { plannedFor: day, scheduledAt: when, estimateMinutes: minutes } });
    return { cal: await follow(user, task, when, minutes) };
  }
  const deal = s.dealId ? await db.deal.findUnique({ where: { id: s.dealId }, select: { id: true, accountId: true } }) : null;
  const due = s.in != null && s.in >= 0 ? addDays(today(), s.in) : day;
  const task = await db.task.create({
    data: { title: s.title.slice(0, 200), family: s.family, activity: s.activity, purpose: s.detail.slice(0, 500), refLabel: s.code || null, refHref: s.href, sourceKey: s.key, dealId: deal?.id ?? null, accountId: deal?.accountId ?? s.accountId ?? null, assigneeId: user.id, dueDate: due, plannedFor: day, scheduledAt: when, estimateMinutes: minutes },
  });
  return { cal: await follow(user, { id: task.id, outlookEventId: null }, when, minutes) };
}

/** «Agendar»: the suggestion becomes a real block. Dropped on the week, it takes that day and hour; from the button,
 *  the first free gap of the week, on or before the day it is for. */
export async function scheduleSuggestion(key: string, w: string, at?: { day: string; start: number }): Promise<Done> {
  const user = await requireUser();
  const { week, s } = await mySuggestion(user, key, w);
  if (!s) return { ok: false, msg: say(user, "Esa sugerencia ya no está: algo cambió desde que abriste la pantalla.", "That suggestion is gone: something changed since you opened the screen.") };
  const minutes = clampMinutes(s.minutes);
  const drop = at && placeSchema.safeParse({ day: at.day, start: snap(at.start), minutes }).success ? { day: at.day, start: snap(at.start) } : null;
  const by = s.in != null && s.in >= 0 ? iso(addDays(today(), s.in)) : undefined;
  const spot = drop ?? placeInWeek(week, minutes, { day: s.day, by }, user.workdayMinutes);
  if (!spot) return { ok: false, msg: say(user, "No queda un espacio libre en esta semana. Arrástrala a la hora que prefieras, o agéndala en la próxima semana.", "There is no free gap left this week. Drag it to the hour you prefer, or schedule it next week.") };
  const made = await makeBlock(user, s, spot, minutes);
  if (!made) return { ok: false, msg: say(user, "Ese pendiente ya no es tuyo.", "That to-do is no longer yours.") };
  refreshApp();
  return { ok: true, cal: made.cal, msg: say(user, `Agendado el ${dayText(user, spot.day)} a las ${hour(spot.start)}.`, `Scheduled for ${dayText(user, spot.day)} at ${hour(spot.start)}.`) };
}

/** «Agendar lo que tiene fecha esta semana»: every suggestion with a date inside the week, in order, each in its
 *  first free gap, and only while it fits without touching the time kept for urgencies. */
export async function scheduleDue(w: string): Promise<Done> {
  const user = await requireUser();
  let week = await buildWeek(user, weekOf(w));
  const last = week.end, now = today();
  const due = week.suggestions.filter((s) => s.in != null && iso(addDays(now, Math.max(0, s.in))) <= last);
  let placed = 0, left = 0, free = week.load.free;
  for (const s of due) {
    const minutes = clampMinutes(s.minutes);
    const by = iso(addDays(now, Math.max(0, s.in!)));
    const spot = free >= minutes ? placeInWeek(week, minutes, { day: s.day, by }, user.workdayMinutes) : null;
    if (!spot || !(await makeBlock(user, s, spot, minutes))) { left++; continue; }
    placed++; free -= minutes;
    week = { ...week, blocks: [...week.blocks, { id: `new-${placed}`, title: s.title, day: spot.day, start: spot.start, minutes, family: s.family, guessed: false, activity: null, purpose: null, done: false, account: null, dealId: null, dealCode: null, refLabel: null, href: null, seriesId: null, inOutlook: false, due: null, from: null }] };
  }
  refreshApp();
  if (!due.length) return { ok: true, msg: say(user, "No hay sugerencias con fecha en esta semana.", "No suggestion has a date in this week.") };
  return { ok: placed > 0, msg: say(user, `${placed === 1 ? "Quedó 1 bloque agendado" : `Quedaron ${placed} bloques agendados`}${left ? `; ${left === 1 ? "1 no cupo" : `${left} no cupieron`} sin usar tu reserva para urgencias` : ""}.`, `${placed === 1 ? "1 block scheduled" : `${placed} blocks scheduled`}${left ? `; ${left} did not fit without using your reserve for urgencies` : ""}.`) };
}

/** «Posponer» (until a day, when it comes back by itself) and «No requiere acción» (it stays out unless the matter
 *  becomes more serious than it is today). */
export async function markSuggestion(key: string, state: "SNOOZED" | "DISMISSED", tone: string, until?: string): Promise<Done> {
  const user = await requireUser();
  if (!key || key.length > 200) return { ok: false, msg: "" };
  const now = today();
  const day = state === "SNOOZED" ? (isDay(until) && dayOf(until) > now ? dayOf(until) : null) : null;
  if (state === "SNOOZED" && !day) return { ok: false, msg: say(user, "Elige un día futuro para traerla de vuelta.", "Choose a future day to bring it back.") };
  const data = { state, until: day, tone: ["risk", "attn", "info"].includes(tone) ? tone : "info", toName: null };
  await db.workSuggestionMark.upsert({ where: { userId_key: { userId: user.id, key } }, create: { userId: user.id, key, ...data }, update: data });
  refreshApp();
  return { ok: true, msg: state === "SNOOZED" ? say(user, `Pospuesta: vuelve el ${dayText(user, iso(day!))}.`, `Postponed: it comes back on ${dayText(user, iso(day!))}.`) : say(user, "Anotado: no requiere acción. Si el asunto se vuelve más serio, SOLU la trae de vuelta.", "Noted: no action needed. If the matter becomes more serious, SOLU brings it back.") };
}

/** «Volver a mostrar» / «Traer de vuelta». */
export async function unmarkSuggestion(key: string): Promise<Done> {
  const user = await requireUser();
  await db.workSuggestionMark.deleteMany({ where: { userId: user.id, key } });
  refreshApp();
  return { ok: true, msg: say(user, "De vuelta entre las sugerencias.", "Back among the suggestions.") };
}

/** «Delegar» a suggestion: the other person gets it as a to-do with the fact and the link, and it leaves my list
 *  while theirs stays open. */
export async function delegateSuggestion(key: string, w: string, toId: string): Promise<Done> {
  const user = await requireUser();
  const to = await teammate(user, toId);
  if (!to) return { ok: false, msg: say(user, "Elige a quién se la pasas.", "Choose who you hand it to.") };
  const { s } = await mySuggestion(user, key, w);
  if (!s) return { ok: false, msg: say(user, "Esa sugerencia ya no está: algo cambió desde que abriste la pantalla.", "That suggestion is gone: something changed since you opened the screen.") };
  if (s.taskId) return delegateBlock(s.taskId, to.id);
  const deal = s.dealId ? await db.deal.findUnique({ where: { id: s.dealId }, select: { id: true, accountId: true } }) : null;
  await db.$transaction([
    db.task.create({ data: { title: s.title.slice(0, 200), family: s.family, activity: s.activity, purpose: s.detail.slice(0, 500), refLabel: s.code || null, refHref: s.href, sourceKey: s.key, dealId: deal?.id ?? null, accountId: deal?.accountId ?? s.accountId ?? null, assigneeId: to.id, dueDate: s.in != null && s.in >= 0 ? addDays(today(), s.in) : null, estimateMinutes: clampMinutes(s.minutes), delegatedByName: user.name } }),
    db.workSuggestionMark.upsert({ where: { userId_key: { userId: user.id, key } }, create: { userId: user.id, key, state: "DELEGATED", toName: to.name, tone: s.tone }, update: { state: "DELEGATED", toName: to.name, tone: s.tone, until: null } }),
  ]);
  refreshApp();
  return { ok: true, msg: say(user, `Listo: ahora la tiene ${to.name}. Vuelve a tu lista si su pendiente se cierra y el asunto sigue abierto.`, `Done: ${to.name} has it now. It returns to your list if their to-do is closed and the matter is still open.`) };
}

/** «Reservar 30 min» / «Reservar 60 min» on one of Mis Top 5. */
export async function reserveTop(dealId: string, minutes: number, w: string): Promise<Done> {
  const user = await requireUser();
  const deal = await db.deal.findUnique({ where: { id: dealId }, select: { id: true, code: true, title: true, accountId: true, ownerId: true, nextMove: true, nextMoveDate: true, stage: true, poAcceptedAt: true, account: { select: { name: true } } } });
  if (!deal || !canEdit(user, deal.ownerId)) return { ok: false, msg: say(user, "Esa Necesidad no es tuya.", "That Need is not yours.") };
  const mins = clampMinutes(minutes);
  const week = await buildWeek(user, weekOf(w));
  const spot = placeInWeek(week, mins, { by: deal.nextMoveDate && deal.nextMoveDate >= today() ? iso(deal.nextMoveDate) : undefined }, user.workdayMinutes);
  if (!spot) return { ok: false, msg: say(user, "No queda un espacio libre en esta semana. Mueve o acorta un bloque, o reserva en la próxima semana.", "There is no free gap left this week. Move or shorten a block, or reserve next week.") };
  const day = dayOf(spot.day), when = bogotaTime(day, spot.start);
  const title = (deal.nextMove?.trim() || say(user, `Mover ${deal.code ?? "la Necesidad"} · ${deal.account.name}`, `Move ${deal.code ?? "the Need"} · ${deal.account.name}`)).slice(0, 200);
  const task = await db.task.create({ data: { title, family: deal.poAcceptedAt || deal.stage === "WON" ? "CUMPLIR" : "CONVERTIR", dealId: deal.id, accountId: deal.accountId, assigneeId: user.id, dueDate: deal.nextMoveDate ?? day, plannedFor: day, scheduledAt: when, estimateMinutes: mins } });
  const cal = await follow(user, { id: task.id, outlookEventId: null }, when, mins);
  refreshApp();
  return { ok: true, cal, msg: say(user, `Reservado el ${dayText(user, spot.day)} a las ${hour(spot.start)}.`, `Reserved for ${dayText(user, spot.day)} at ${hour(spot.start)}.`) };
}

// ---------- Blocks that repeat every week ----------

const seriesSchema = z.object({ title: z.string().trim().min(1).max(200), family: z.string().refine(isFamily), activity: z.string().optional(), weekdays: z.array(z.number().int().min(1).max(7)).min(1), time: z.string(), minutes: z.coerce.number() });
export type SeriesInput = z.input<typeof seriesSchema>;

/** «Modificar todas»: the series changes, and with it every block of it that is still open from today on. */
export async function saveSeries(id: string, input: SeriesInput): Promise<Done> {
  const user = await requireUser();
  const f = seriesSchema.safeParse(input);
  const start = f.success ? minutesOf(f.data.time) : null;
  if (!f.success || start == null) return { ok: false, msg: say(user, "Revisa el nombre, los días y la hora.", "Check the name, the days and the hour.") };
  const s = await db.workSeries.findFirst({ where: { id, userId: user.id, endedAt: null } });
  if (!s) return { ok: false, msg: say(user, "Ese bloque repetido ya no existe.", "That repeating block no longer exists.") };
  const v = f.data, minutes = clampMinutes(v.minutes), weekdays = [...new Set(v.weekdays)].sort(), now = today();
  const activity = activityOf(v.activity)?.key ?? null;
  await db.workSeries.update({ where: { id: s.id }, data: { title: v.title, family: v.family, activity, weekdays, startMin: start, minutes } });
  const open = await db.task.findMany({ where: { seriesId: s.id, assigneeId: user.id, status: "OPEN", seriesDay: { gte: now } } });
  for (const k of open) {
    if (!weekdays.includes(weekdayOf(k.seriesDay!))) { await unfollow(user, k.outlookEventId); await db.task.delete({ where: { id: k.id } }); continue; }
    const at = bogotaTime(k.seriesDay!, start);
    await db.task.update({ where: { id: k.id }, data: { title: v.title, family: v.family, activity, plannedFor: k.seriesDay, scheduledAt: at, estimateMinutes: minutes } });
    if (k.outlookEventId) await follow(user, k, at, minutes);
  }
  await ensureSeries(user, weekStartOf(now), now);
  refreshApp();
  return { ok: true, msg: say(user, "Listo: cambió en todas las semanas que vienen.", "Done: changed for all the weeks to come.") };
}

/** «Pausar» (its coming blocks leave the week until it is resumed), «Reanudar» and «Terminar». */
export async function setSeries(id: string, what: "pause" | "resume" | "end"): Promise<Done> {
  const user = await requireUser();
  const s = await db.workSeries.findFirst({ where: { id, userId: user.id, endedAt: null } });
  if (!s) return { ok: false, msg: say(user, "Ese bloque repetido ya no existe.", "That repeating block no longer exists.") };
  const now = today();
  if (what === "resume") {
    await db.workSeries.update({ where: { id: s.id }, data: { pausedAt: null } });
    await ensureSeries(user, weekStartOf(now), now);
  } else {
    const open = await db.task.findMany({ where: { seriesId: s.id, assigneeId: user.id, status: "OPEN", seriesDay: { gte: now } }, select: { id: true, outlookEventId: true } });
    for (const k of open) await unfollow(user, k.outlookEventId);
    await db.$transaction([
      db.task.deleteMany({ where: { id: { in: open.map((k) => k.id) } } }),
      db.workSeries.update({ where: { id: s.id }, data: what === "pause" ? { pausedAt: new Date() } : { endedAt: new Date() } }),
    ]);
  }
  refreshApp();
  return { ok: true, msg: what === "pause" ? say(user, "En pausa: no aparece en tus semanas hasta que lo reanudes.", "Paused: it stays out of your weeks until you resume it.") : what === "resume" ? say(user, "Reanudado: vuelve a aparecer desde hoy.", "Resumed: it appears again from today.") : say(user, "Terminado: ya no se repite. Los bloques que ya hiciste se conservan.", "Ended: it no longer repeats. The blocks you already did are kept.") };
}

// ---------- Kept from Mi Plan ----------

export async function unplanTask(taskId: string) {
  const user = await requireUser();
  await db.task.update({ where: { id: taskId, assigneeId: user.id }, data: { plannedFor: null } });
  refreshApp();
}

export async function setEstimate(taskId: string, formData: FormData) {
  const user = await requireUser();
  const minutes = Math.max(5, Math.min(600, Number(formData.get("minutes") || 30)));
  await db.task.update({ where: { id: taskId, assigneeId: user.id }, data: { estimateMinutes: minutes } });
  refreshApp();
}

/** «Enviar a mi Outlook»: every open block from today on that is not in the calendar yet. A block with an hour goes
 *  at its hour; one without goes into the first free gap of its day. */
export async function pushPlanToOutlook(formData: FormData) {
  const user = await requireUser();
  const { redirect } = await import("next/navigation");
  if (!user.outlookConnectedAt) redirect("/profile?cal=connect");
  const w = String(formData.get("w") ?? "");
  const back = `/mi-plan${isDay(w) ? `?w=${w}&` : "?"}`;
  const tasks = await db.task.findMany({ where: { assigneeId: user.id, status: "OPEN", plannedFor: { gte: today() }, outlookEventId: null }, select: { id: true, scheduledAt: true, estimateMinutes: true, outlookEventId: true } });
  let target: string;
  try {
    let n = 0, failed: string | undefined;
    for (const k of tasks.filter((x) => x.scheduledAt)) {
      const err = await follow(user, k, k.scheduledAt, k.estimateMinutes ?? 30);
      if (err) failed = err; else n++;
    }
    const placed = await placeTasksInOutlook(user, tasks.filter((x) => !x.scheduledAt).map((x) => x.id));
    target = failed ? `${back}cal=${failed}` : `${back}outlook=${n + placed.length}`;
  } catch (e) {
    target = `${back}cal=${outlookErrorCode(e)}`;
  }
  refreshApp();
  redirect(target);
}
