"use server";

import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser, type SessionUser } from "@/lib/auth";
import { canEdit, canManageAll, canProspect, PROSPECT_ROLES } from "@/lib/permissions";
import { addDays, today } from "@/lib/domain";
import { isWorkingDay } from "@/lib/holidays";
import { refreshApp } from "@/lib/revalidate";
import { bogotaTime, createEvent, deleteEvent, moveEvent } from "@/lib/outlook";
import { outlookErrorCode, placeTasksInOutlook, taskEventContent } from "@/lib/outlook-sync";
import { buildWeek, dayOfInstant, ensureSeries, placeInWeek } from "@/lib/week";
import { activityOf, clampMinutes, dayOf, DEFAULT_MINUTES, FAMILY, hm, isFamily, iso, minutesOf, parseWeek, snap, weekdayOf, weekStartOf, type Family } from "@/lib/week-rules";
import { isResult, parseWorked, RESULT, resultName, timerReading, type Result } from "@/lib/day-rules";
import { readSaid, type VoiceBlock, type VoiceRead } from "@/lib/day-voice";
import { protectKey } from "@/lib/close-rules";
import { saidNote } from "@/lib/voice-rules";
import { blockUntouched, carriedGoal, clampTarget, GOAL, INVITE_KEY, isGoalKind, isResult as isGoalResult, LIST, listOf, MONDAY, removedThisWeek, RESULT as GOAL_RESULT, SERIES_KIND, SESSION_TITLE, type GoalResult } from "@/lib/monday-rules";
import { freezeMonday, goalOfLine, mondayReview, sessionLine, sessionOf, sessionTask } from "@/lib/monday";

// MI SEMANA: what each button does. A work block is a to-do with time, so everything here writes Task; the
// calendar in Outlook follows when the person connected it, and a failure there never loses the block.

/** What a button answers to the screen: a line to show, and (when Outlook did not follow) why. */
export type Done = { ok: boolean; msg: string; cal?: string; /** where a new block landed */ at?: { day: string; start: number | null }; /** why not: the suggestion is gone, or the week is full */ code?: "gone" | "full" };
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

// «Lunes de prospección»: the session of a week stays inside that week (the next week has its own) and is the
// person's own, so it is never handed to someone else.
const isSession = async (task: { seriesId: string | null }) => !!task.seriesId && (await db.workSeries.count({ where: { id: task.seriesId, kind: SERIES_KIND } })) > 0;
async function outOfItsWeek(user: SessionUser, task: { seriesId: string | null; seriesDay: Date | null }, to: Date): Promise<Done | null> {
  if (!task.seriesDay || weekStartOf(to).getTime() === weekStartOf(task.seriesDay).getTime() || !(await isSession(task))) return null;
  return { ok: false, msg: say(user, "La sesión de esta semana se queda en esta semana: la próxima ya tiene la suya. Si esta semana no la vas a hacer, puedes quitarla de la semana.", "This week's session stays in this week: next week already has its own. If you will not hold it this week, you can take it out of the week.") };
}

/** A block that leaves a day that already came for a later one was rescheduled. Mi día keeps the fact, to learn
 *  from it; it is never a mark against anyone. */
function movedNote(user: SessionUser, task: { id: string; status: string; plannedFor: Date | null; scheduledAt: Date | null }, to: Date) {
  const from = task.scheduledAt ? dayOfInstant(task.scheduledAt) : task.plannedFor;
  return from && task.status === "OPEN" && from <= today() && to > from ? [db.workEntry.create({ data: { taskId: task.id, userId: user.id, day: from, kind: "MOVE", nextOn: to } })] : [];
}

const placeSchema = z.object({ day: z.string().refine(isDay), start: z.number().int().min(0).max(24 * 60 - 15).nullable(), minutes: z.number() });

/** Drag, resize or the hour boxes of a block: its day, its hour (none = on the day, no hour yet) and how long. */
export async function placeBlock(taskId: string, day: string, start: number | null, minutes: number): Promise<Done> {
  const { user, task } = await ownBlock(taskId);
  if (!task) return { ok: false, msg: say(user, "Ese bloque ya no está en tu semana.", "That block is no longer in your week.") };
  const f = placeSchema.safeParse({ day, start: start == null ? null : snap(start), minutes });
  if (!f.success) return { ok: false, msg: say(user, "No pude leer el día o la hora.", "I could not read the day or the hour.") };
  const stays = await outOfItsWeek(user, task, dayOf(f.data.day));
  if (stays) return stays;
  const mins = clampMinutes(f.data.minutes);
  const at = f.data.start == null ? null : bogotaTime(dayOf(f.data.day), Math.min(f.data.start, 24 * 60 - mins));
  await db.$transaction([db.task.update({ where: { id: task.id }, data: { plannedFor: dayOf(f.data.day), scheduledAt: at, estimateMinutes: mins } }), ...movedNote(user, task, dayOf(f.data.day))]);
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
  const stays = await outOfItsWeek(user, task, dayOf(v.day));
  if (stays) return stays;
  const minutes = clampMinutes(v.minutes);
  const start = minutesOf(v.time);
  const at = start == null ? null : bogotaTime(dayOf(v.day), start);
  const activity = activityOf(v.activity)?.key ?? null;
  await db.$transaction([
    db.task.update({ where: { id: task.id }, data: { title: v.title, family: isFamily(v.family) ? v.family : activityOf(activity)?.family ?? null, activity, purpose: v.purpose || null, plannedFor: dayOf(v.day), scheduledAt: at, estimateMinutes: minutes } }),
    ...movedNote(user, task, dayOf(v.day)),
  ]);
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

/** «Abrir de nuevo»: the block is open again. The time and the notes already on record stay. */
export async function reopenBlock(taskId: string): Promise<Done> {
  const { user, task } = await ownBlock(taskId);
  if (!task) return { ok: false, msg: say(user, "Ese bloque ya no está en tu semana.", "That block is no longer in your week.") };
  await db.task.update({ where: { id: task.id }, data: { status: "OPEN", completedAt: null, result: null, resultAt: null } });
  refreshApp();
  return { ok: true, msg: say(user, "Bloque abierto de nuevo.", "Block open again.") };
}

/** «Quitar de la semana»: the to-do stays in Pendientes without time. «Borrar»: it is gone. A block of a weekly
 *  series is taken out for that week only, either way. */
export async function removeBlock(taskId: string, how: "unplan" | "delete"): Promise<Done> {
  const { user, task } = await ownBlock(taskId);
  if (!task) return { ok: false, msg: say(user, "Ese bloque ya no está en tu semana.", "That block is no longer in your week.") };
  // Real time already told is never lost with the block: it is closed with its result, or taken out of the week.
  if ((how === "delete" || task.seriesId) && (await db.workEntry.count({ where: { taskId: task.id, kind: "TIME" } })) > 0) {
    return { ok: false, msg: say(user, "Este bloque ya tiene tiempo real registrado, así que no se borra. Ciérralo con «Finalizar» (por ejemplo «No fue necesario») y el tiempo se conserva.", "This block already has real time on record, so it is not deleted. Close it with \"Finish\" (for example \"Not needed\") and the time is kept.") };
  }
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
  else await db.task.update({ where: { id: task.id }, data: { plannedFor: null, scheduledAt: null, outlookEventId: null, timerAt: null } });
  refreshApp();
  return { ok: true, msg: how === "delete" ? say(user, "Bloque borrado.", "Block deleted.") : say(user, "Quitado de la semana. Sigue en tus pendientes, sin tiempo reservado.", "Taken out of the week. It stays in your to-dos, with no time reserved.") };
}

/** «Llevar a la próxima semana»: same weekday and hour, seven days later (the next working day if that one is not). */
export async function toNextWeek(taskId: string): Promise<Done> {
  const { user, task } = await ownBlock(taskId);
  if (!task || !task.plannedFor) return { ok: false, msg: say(user, "Ese bloque ya no está en tu semana.", "That block is no longer in your week.") };
  const stays = await outOfItsWeek(user, task, addDays(task.plannedFor, 7));
  if (stays) return stays;
  let day = addDays(task.plannedFor, 7), shift = 7;
  while (!isWorkingDay(day) && shift < 14) { day = addDays(day, 1); shift++; }
  const at = task.scheduledAt ? addDays(task.scheduledAt, shift) : null;
  await db.$transaction([db.task.update({ where: { id: task.id }, data: { plannedFor: day, scheduledAt: at } }), ...movedNote(user, task, day)]);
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
  if (await isSession(task)) return { ok: false, msg: say(user, "Tu Lunes de prospección es tu compromiso contigo: no se delega. Si esta semana no lo vas a hacer, puedes quitarlo de la semana.", "Your Prospecting Monday is your commitment to yourself: it is not delegated. If you will not hold it this week, you can take it out of the week.") };
  await unfollow(user, task.outlookEventId);
  await db.task.update({ where: { id: task.id }, data: { assigneeId: to.id, plannedFor: null, scheduledAt: null, outlookEventId: null, seriesId: null, seriesDay: null, delegatedByName: user.name, timerAt: null } });
  refreshApp();
  return { ok: true, msg: say(user, `Listo: ahora lo tiene ${to.name}. Lo verá entre lo que SOLU le sugiere, con tu nombre.`, `Done: ${to.name} has it now. They will see it among SOLU's suggestions, with your name.`) };
}

// ---------- What SOLU suggests ----------

const weekOf = (w: string) => parseWeek(w, today());
async function mySuggestion(user: SessionUser, key: string, w: string) {
  const week = await buildWeek(user, weekOf(w));
  // «Lunes de prospección»: its lines (prospects, suppliers, replies) are scheduled with this same button.
  const s: (typeof week.suggestions)[number] | null = week.suggestions.find((x) => x.key === key) ?? (await sessionLine(user, key));
  return { week, s };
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
 *  the first free gap of the week, on or before the day it is for. `prefer`: the day to try first («Agendar mañana»
 *  in the closing of the day). */
export async function scheduleSuggestion(key: string, w: string, at?: { day: string; start: number }, prefer?: string): Promise<Done> {
  const user = await requireUser();
  const { week, s } = await mySuggestion(user, key, w);
  if (!s) return { ok: false, code: "gone", msg: say(user, "Esa sugerencia ya no está: algo cambió desde que abriste la pantalla.", "That suggestion is gone: something changed since you opened the screen.") };
  const minutes = clampMinutes(s.minutes);
  const drop = at && placeSchema.safeParse({ day: at.day, start: snap(at.start), minutes }).success ? { day: at.day, start: snap(at.start) } : null;
  const by = s.in != null && s.in >= 0 ? iso(addDays(today(), s.in)) : undefined;
  const spot = drop ?? placeInWeek(week, minutes, isDay(prefer) ? { day: prefer } : { day: s.day, by }, user.workdayMinutes);
  if (!spot) return { ok: false, code: "full", msg: say(user, "No queda un espacio libre en esta semana. Arrástrala a la hora que prefieras, o agéndala en la próxima semana.", "There is no free gap left this week. Drag it to the hour you prefer, or schedule it next week.") };
  const made = await makeBlock(user, s, spot, minutes);
  if (!made) return { ok: false, code: "gone", msg: say(user, "Ese pendiente ya no es tuyo.", "That to-do is no longer yours.") };
  refreshApp();
  return { ok: true, cal: made.cal, at: spot, msg: say(user, `Agendado el ${dayText(user, spot.day)} a las ${hour(spot.start)}.`, `Scheduled for ${dayText(user, spot.day)} at ${hour(spot.start)}.`) };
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
    week = { ...week, blocks: [...week.blocks, { id: `new-${placed}`, title: s.title, day: spot.day, start: spot.start, minutes, family: s.family, guessed: false, activity: null, purpose: null, done: false, account: null, dealId: null, dealCode: null, refLabel: null, href: null, seriesId: null, inOutlook: false, due: null, from: null, real: 0, timerAt: null, result: null, unplanned: false, accountHref: null, log: [] }] };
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
  if (!s) return { ok: false, code: "gone", msg: say(user, "Esa sugerencia ya no está: algo cambió desde que abriste la pantalla.", "That suggestion is gone: something changed since you opened the screen.") };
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

// ---------- Mi día: real time, notes and what changed (document §17–§22) ----------

const sameDay = (at: Date) => dayOfInstant(at).getTime() === today().getTime();
const nextWorkingDay = (from: Date) => { let d = addDays(from, 1), k = 0; while (!isWorkingDay(d) && k++ < 10) d = addDays(d, 1); return d; };
const badTime = (user: SessionUser): Done => ({ ok: false, msg: say(user, "No entendí el tiempo. Escríbelo como 45 min, 1:15 o 1 h 30.", "I could not read the time. Write it like 45 min, 1:15 or 1 h 30.") });

/** Stops whatever timer the person has running (one at a time) and counts its time when it can be trusted. */
async function stopRunning(user: SessionUser, except?: string) {
  const running = await db.task.findMany({ where: { assigneeId: user.id, timerAt: { not: null }, ...(except ? { id: { not: except } } : {}) }, select: { id: true, title: true, timerAt: true } });
  let last: { title: string; minutes: number; trusted: boolean } | null = null;
  for (const k of running) {
    const r = timerReading(k.timerAt!, new Date(), sameDay(k.timerAt!));
    await db.$transaction([
      db.task.update({ where: { id: k.id }, data: { timerAt: null } }),
      ...(r.trusted && r.minutes >= 1 ? [db.workEntry.create({ data: { taskId: k.id, userId: user.id, day: today(), kind: "TIME", minutes: r.minutes, source: "TIMER" } })] : []),
    ]);
    last = { title: k.title, ...r };
  }
  return last;
}

/** «Iniciar»: the timer of this block starts. One block runs at a time: another one running is stopped and counted. */
export async function startTimer(taskId: string): Promise<Done> {
  const { user, task } = await ownBlock(taskId);
  if (!task || task.status === "DONE") return { ok: false, msg: say(user, "Ese bloque ya no está abierto.", "That block is no longer open.") };
  if (task.timerAt && sameDay(task.timerAt)) return { ok: true, msg: say(user, "El cronómetro de este bloque ya está en marcha.", "This block's timer is already running.") };
  const prev = await stopRunning(user, task.id);
  await db.task.update({ where: { id: task.id }, data: { timerAt: new Date() } });
  refreshApp();
  const also = !prev ? "" : prev.trusted
    ? (prev.minutes >= 1 ? say(user, ` Detuve el de «${prev.title}» y conté ${hm(prev.minutes)}.`, ` I stopped the one on "${prev.title}" and counted ${hm(prev.minutes)}.`) : "")
    : say(user, ` El de «${prev.title}» llevaba demasiado tiempo abierto y no lo conté: si trabajaste en él, anota el tiempo a mano.`, ` The one on "${prev.title}" had been open too long and I did not count it: if you worked on it, add the time by hand.`);
  return { ok: true, msg: say(user, "Cronómetro en marcha.", "Timer running.") + also };
}

/** «Detener»: the time since «Iniciar» is counted and the block stays open. */
export async function stopTimer(taskId: string): Promise<Done> {
  const { user, task } = await ownBlock(taskId);
  if (!task?.timerAt) return { ok: false, msg: say(user, "El cronómetro de ese bloque no está en marcha.", "That block's timer is not running.") };
  const r = timerReading(task.timerAt, new Date(), sameDay(task.timerAt));
  await db.$transaction([
    db.task.update({ where: { id: task.id }, data: { timerAt: null } }),
    ...(r.trusted && r.minutes >= 1 ? [db.workEntry.create({ data: { taskId: task.id, userId: user.id, day: today(), kind: "TIME", minutes: r.minutes, source: "TIMER" } })] : []),
  ]);
  refreshApp();
  if (!r.trusted) return { ok: false, msg: say(user, "Ese cronómetro llevaba demasiado tiempo abierto y no lo conté. Dime cuánto trabajaste con «Registrar avance».", "That timer had been open too long and I did not count it. Tell me how long you worked with \"Log progress\".") };
  return { ok: true, msg: r.minutes >= 1 ? say(user, `Conté ${hm(r.minutes)}. El bloque sigue abierto.`, `Counted ${hm(r.minutes)}. The block stays open.`) : say(user, "Fue menos de un minuto: no conté nada.", "It was less than a minute: nothing counted.") };
}

/** A note on a block tied to a Need is also part of that Need's history. */
async function noteOnNeed(user: SessionUser, task: { dealId: string | null }, subject: string, body: string | null) {
  if (!task.dealId) return;
  const deal = await db.deal.findUnique({ where: { id: task.dealId }, select: { id: true, accountId: true } });
  if (deal) await db.activity.create({ data: { type: "NOTE", subject: subject.slice(0, 200), body: body ? body.slice(0, 2000) : null, userId: user.id, accountId: deal.accountId, dealId: deal.id } });
}

/** «Registrar avance» (time worked, told by hand, and what moved) and «Añadir nota» (the note alone). The block
 *  stays open. Time told by hand counts on the day it is told. */
export async function logProgress(taskId: string, input: { worked?: string; text?: string; via?: "VOICE" }): Promise<Done> {
  const { user, task } = await ownBlock(taskId);
  if (!task) return { ok: false, msg: say(user, "Ese bloque ya no está en tu semana.", "That block is no longer in your week.") };
  const text = String(input.text ?? "").trim().slice(0, 1000);
  const raw = String(input.worked ?? "").trim();
  const minutes = raw ? parseWorked(raw) : null;
  if (raw && minutes == null) return badTime(user);
  if (!minutes && !text) return { ok: false, msg: say(user, "Escribe cuánto trabajaste o una nota.", "Write how long you worked or a note.") };
  await db.$transaction([
    ...(minutes ? [db.workEntry.create({ data: { taskId: task.id, userId: user.id, day: today(), kind: "TIME", minutes, source: input.via === "VOICE" ? "VOICE" : "MANUAL" } })] : []),
    ...(text ? [db.workEntry.create({ data: { taskId: task.id, userId: user.id, day: today(), kind: "NOTE", text } })] : []),
  ]);
  if (text) await noteOnNeed(user, task, text, null);
  refreshApp();
  return { ok: true, msg: [minutes ? say(user, `Anotado: ${hm(minutes)} de trabajo real.`, `Noted: ${hm(minutes)} of real work.`) : "", text ? (task.dealId ? say(user, "Nota guardada; queda también en la historia de la Necesidad.", "Note saved; it is also in the Need's history.") : say(user, "Nota guardada.", "Note saved.")) : ""].filter(Boolean).join(" ") };
}

/** «Quitar» on a line of time or a note the person wrote by mistake. */
export async function removeEntry(entryId: string): Promise<Done> {
  const user = await requireUser();
  const r = await db.workEntry.deleteMany({ where: { id: entryId, userId: user.id, kind: { in: ["TIME", "NOTE"] } } });
  refreshApp();
  return r.count ? { ok: true, msg: say(user, "Quitado.", "Removed.") } : { ok: false, msg: say(user, "Esa línea ya no está.", "That line is gone.") };
}

const closeSchema = z.object({
  result: z.string().refine(isResult),
  /** real time to add now, as the person writes it; empty = whatever the running timer measured */
  worked: z.string().trim().max(40).optional(),
  text: z.string().trim().max(1000).optional(),
  next: z.string().trim().max(200).optional(), nextOn: z.string().optional(),
  /** «Reprogramado»: where the block goes */
  day: z.string().optional(), time: z.string().optional(),
  /** the time was said aloud («Registrar por voz») */
  via: z.enum(["VOICE"]).optional(),
});
export type CloseInput = z.input<typeof closeSchema>;

/** «Finalizar»: what changed, in one click (document §21). Every result closes the block except «Reprogramado»,
 *  which moves it. The next move the person names goes where it belongs: to the Need the block is tied to (its
 *  next move, or its controlled wait), or to a to-do on the day named. Nothing asks for a written account. */
export async function closeBlock(taskId: string, input: CloseInput): Promise<Done> {
  const { user, task } = await ownBlock(taskId);
  if (!task) return { ok: false, msg: say(user, "Ese bloque ya no está en tu semana.", "That block is no longer in your week.") };
  const f = closeSchema.safeParse(input);
  if (!f.success) return { ok: false, msg: say(user, "Elige qué cambió.", "Choose what changed.") };
  const v = f.data, result = v.result as Result, now = today(), at = new Date();
  const raw = v.worked ?? "";
  const told = raw ? parseWorked(raw) : null;
  if (raw && told == null) return badTime(user);
  const reading = task.timerAt ? timerReading(task.timerAt, at, sameDay(task.timerAt)) : null;
  const measured = reading?.trusted && reading.minutes >= 1 ? reading.minutes : null;
  const minutes = told ?? measured;
  const source = told != null && !(measured != null && Math.abs(told - measured) <= 1) ? (v.via === "VOICE" ? "VOICE" : "MANUAL") : "TIMER";
  const time = minutes ? [db.workEntry.create({ data: { taskId: task.id, userId: user.id, day: now, kind: "TIME", minutes, source } })] : [];
  const worked = minutes ? say(user, ` Tiempo real: ${hm(minutes)}.`, ` Real time: ${hm(minutes)}.`) : "";

  if (result === "MOVED") {
    if (!isDay(v.day)) return { ok: false, msg: say(user, "Elige el día al que pasa el bloque.", "Choose the day the block moves to.") };
    const stays = await outOfItsWeek(user, task, dayOf(v.day));
    if (stays) return stays;
    const day = dayOf(v.day), start = minutesOf(v.time), mins = task.estimateMinutes ?? DEFAULT_MINUTES;
    const when = start == null ? null : bogotaTime(day, Math.min(start, 24 * 60 - mins));
    const from = task.scheduledAt ? dayOfInstant(task.scheduledAt) : task.plannedFor;
    await db.$transaction([
      db.task.update({ where: { id: task.id }, data: { plannedFor: day, scheduledAt: when, timerAt: null, status: "OPEN", completedAt: null, result: null, resultAt: null } }),
      db.workEntry.create({ data: { taskId: task.id, userId: user.id, day: from ?? now, kind: "MOVE", nextOn: day, text: v.text || null } }),
      ...time,
    ]);
    const cal = await follow(user, task, when, mins);
    refreshApp();
    return { ok: true, cal, msg: say(user, `Reprogramado para el ${dayText(user, v.day)}${start == null ? ", sin hora" : ` a las ${hour(start)}`}.`, `Rescheduled for ${dayText(user, v.day)}${start == null ? ", with no hour" : ` at ${hour(start)}`}.`) + worked };
  }

  const next = (v.next ?? "").trim();
  const nextDay = next ? (isDay(v.nextOn) ? dayOf(v.nextOn) : nextWorkingDay(now)) : null;
  await db.$transaction([
    db.task.update({ where: { id: task.id }, data: { status: "DONE", completedAt: at, result, resultAt: at, timerAt: null } }),
    db.workEntry.create({ data: { taskId: task.id, userId: user.id, day: now, kind: "RESULT", result, text: v.text || null, next: next || null, nextOn: nextDay } }),
    ...time,
  ]);

  // Where the next move goes.
  let where = "";
  const deal = task.dealId ? await db.deal.findUnique({ where: { id: task.dealId }, select: { id: true, code: true, accountId: true, ownerId: true, nextMove: true } }) : null;
  if (deal) {
    const name = resultName(result, es(user));
    await db.activity.create({ data: { type: "NOTE", subject: `✓ ${task.title}`.slice(0, 200), body: [name, v.text, next ? say(user, `Sigue: ${next}`, `Next: ${next}`) : ""].filter(Boolean).join(" · ").slice(0, 2000), userId: user.id, accountId: deal.accountId, dealId: deal.id } });
    if (canEdit(user, deal.ownerId)) {
      if (next && result === "WAITING") {
        await db.deal.update({ where: { id: deal.id }, data: { waitingFor: next, waitingUntil: nextDay, nextMove: null, nextMoveDate: null } });
        where = say(user, ` ${deal.code ?? "La Necesidad"} queda en espera con control hasta el ${dayText(user, iso(nextDay!))}.`, ` ${deal.code ?? "The Need"} is now a controlled wait until ${dayText(user, iso(nextDay!))}.`);
      } else if (next) {
        await db.deal.update({ where: { id: deal.id }, data: { nextMove: next, nextMoveDate: nextDay, waitingFor: null, waitingUntil: null } });
        where = say(user, ` ${deal.code ?? "La Necesidad"} ya tiene su siguiente movimiento para el ${dayText(user, iso(nextDay!))}.`, ` ${deal.code ?? "The Need"} has its next move for ${dayText(user, iso(nextDay!))}.`);
      } else if (deal.nextMove && deal.nextMove === task.title) {
        // The block was the Need's next move and nothing follows yet: the Need says so, and «Hoy» asks what is next.
        await db.deal.update({ where: { id: deal.id }, data: { nextMove: null, nextMoveDate: null } });
        where = say(user, ` ${deal.code ?? "La Necesidad"} quedó sin siguiente movimiento: defínelo cuando lo sepas.`, ` ${deal.code ?? "The Need"} has no next move now: set it when you know it.`);
      }
    }
  } else if (next) {
    const title = (result === "WAITING" ? say(user, `Confirmar si llegó — ${next}`, `Check if it arrived — ${next}`) : next).slice(0, 200);
    await db.task.create({
      data: {
        title, family: task.family, activity: task.activity, accountId: task.accountId, projectId: task.projectId, explorationId: task.explorationId, refLabel: task.refLabel, refHref: task.refHref,
        purpose: say(user, `Viene de «${task.title}» (${resultName(result, true).toLowerCase()}).`, `Follows "${task.title}" (${resultName(result, false).toLowerCase()}).`).slice(0, 500),
        assigneeId: user.id, dueDate: nextDay, plannedFor: nextDay, estimateMinutes: DEFAULT_MINUTES,
      },
    });
    where = say(user, ` El siguiente movimiento quedó en tu semana para el ${dayText(user, iso(nextDay!))}.`, ` The next move is in your week for ${dayText(user, iso(nextDay!))}.`);
  }
  refreshApp();
  return { ok: true, msg: say(user, `Bloque cerrado: ${RESULT[result].name.es.toLowerCase()}.`, `Block closed: ${RESULT[result].name.en.toLowerCase()}.`) + worked + where };
}

// ---------- Mi día · «Registrar por voz» (document §18-C, §19, §20) ----------

/** Bogotá hour of an instant, "14:00". */
const hourOf = (at: Date | null) => { if (!at) return null; const b = new Date(at.getTime() - 5 * 3600000); return hour(b.getUTCHours() * 60 + b.getUTCMinutes()); };
const voiceSelect = { id: true, title: true, scheduledAt: true, family: true, activity: true, status: true, deal: { select: { code: true } }, account: { select: { name: true } } } as const;
const asVoiceBlock = (k: { id: string; title: string; scheduledAt: Date | null; family: string | null; activity: string | null; deal: { code: string | null } | null; account: { name: string } | null }): VoiceBlock =>
  ({ id: k.id, title: k.title, start: hourOf(k.scheduledAt), family: k.family, activity: k.activity, code: k.deal?.code ?? null, account: k.account?.name ?? null });

/** The person's open blocks of today and of the earlier days of this week (what they may be speaking about), and
 *  their open Needs and customers (what work that was not planned may be tied to). */
async function voiceContext(user: SessionUser) {
  const now = today(), ws = weekStartOf(now), end = addDays(now, 1);
  const [tasks, deals, accounts] = await Promise.all([
    db.task.findMany({ where: { assigneeId: user.id, status: "OPEN", OR: [{ scheduledAt: { gte: bogotaTime(ws, 0), lt: bogotaTime(end, 0) } }, { scheduledAt: null, plannedFor: { gte: ws, lte: now } }] }, select: voiceSelect, orderBy: [{ plannedFor: "desc" }, { scheduledAt: "asc" }], take: 30 }),
    db.deal.findMany({ where: { ownerId: user.id, stage: { not: "LOST" }, closedAt: null, resultAchievedAt: null }, select: { code: true, title: true, account: { select: { name: true } } }, orderBy: { updatedAt: "desc" }, take: 40 }),
    db.account.findMany({ where: { ownerId: user.id, internal: false }, select: { name: true }, orderBy: { name: "asc" }, take: 80 }),
  ]);
  const links = [...deals.map((d) => `${d.code ? `${d.code} · ` : ""}${d.account.name} · ${d.title}`.slice(0, 160)), ...accounts.map((a) => a.name.slice(0, 160))];
  return { blocks: tasks.map(asVoiceBlock), links: [...new Set(links)] };
}

export type VoiceAnswer = { ok: true; read: VoiceRead; blocks: { id: string; title: string; start: string | null }[]; links: string[] } | { ok: false; msg: string };

/** What SOLU proposes from what the person said: about the block they opened, or, from «Tu día», about whichever of
 *  today's blocks it was (none = work that was not planned). Nothing is saved here. */
export async function readVoice(input: { text: string; taskId?: string | null }): Promise<VoiceAnswer> {
  const user = await requireUser();
  const text = String(input.text ?? "").trim();
  if (text.length < 3) return { ok: false, msg: say(user, "Di o escribe qué pasó: cuánto trabajaste, qué cambió y qué sigue.", "Say or write what happened: how long you worked, what changed and what comes next.") };
  let block: VoiceBlock | null = null;
  if (input.taskId) {
    const k = await db.task.findFirst({ where: { id: input.taskId, assigneeId: user.id }, select: voiceSelect });
    if (!k) return { ok: false, msg: say(user, "Ese bloque ya no está en tu semana.", "That block is no longer in your week.") };
    block = asVoiceBlock(k);
  }
  const ctx = block ? { blocks: [], links: [] } : await voiceContext(user);
  const read = await readSaid({ text, lang: user.lang === "EN" ? "EN" : "ES", userName: user.name, today: iso(today()), block, blocks: ctx.blocks, links: ctx.links });
  return { ok: true, read, blocks: ctx.blocks.map((b) => ({ id: b.id, title: b.title, start: b.start })), links: ctx.links };
}

const voiceSchema = z.object({
  /** the block it was about; empty = work that was not planned, which becomes a block of today */
  taskId: z.string().nullable().optional(),
  title: z.string().trim().max(200).optional(), family: z.string().optional(), activity: z.string().optional(), link: z.string().trim().max(160).optional(),
  worked: z.string().trim().max(40).optional(),
  result: z.string().optional(),
  outcome: z.string().trim().max(300).optional(), pending: z.string().trim().max(200).optional(),
  next: z.string().trim().max(200).optional(), nextOn: z.string().optional(),
  moveTo: z.string().optional(), moveTime: z.string().optional(),
  /** true: close the block with the result; false: only note the progress (the block stays open) */
  close: z.boolean(),
  /** it was said aloud (not typed) */
  spoken: z.boolean().optional(),
});
export type VoiceInput = z.input<typeof voiceSchema>;

/** The person confirms what SOLU proposed (document §19: "El usuario confirma"). With a result, the block closes the
 *  way «Finalizar» closes it; without one, it is progress and the block stays open. Work that was not planned becomes
 *  a block of today, marked as not planned, so it never counts as planned time. */
export async function confirmVoice(input: VoiceInput): Promise<Done> {
  const user = await requireUser();
  const f = voiceSchema.safeParse(input);
  if (!f.success) return { ok: false, msg: say(user, "No pude leer lo que confirmaste. Revísalo e inténtalo de nuevo.", "I could not read what you confirmed. Check it and try again.") };
  const v = f.data;
  const worked = v.worked ?? "";
  if (worked && parseWorked(worked) == null) return badTime(user);
  const result = v.close ? (isResult(v.result) ? v.result : null) : null;
  if (v.close && !result) return { ok: false, msg: say(user, "Elige qué cambió, o guarda solo el avance.", "Choose what changed, or save the progress only.") };
  if (result === "MOVED" && !isDay(v.moveTo)) return { ok: false, msg: say(user, "Elige el día al que pasa el bloque.", "Choose the day the block moves to.") };
  const note = saidNote(v.outcome ?? "", v.pending ?? "", es(user));
  if (!v.close && !worked && !note) return { ok: false, msg: say(user, "Di o escribe cuánto trabajaste o qué pasó.", "Say or write how long you worked or what happened.") };
  const via = v.spoken ? ("VOICE" as const) : undefined;

  let taskId = v.taskId ?? null, made = "";
  if (taskId) {
    const { task } = await ownBlock(taskId);
    if (!task) return { ok: false, msg: say(user, "Ese bloque ya no está en tu semana.", "That block is no longer in your week.") };
    if (v.close && task.status === "DONE") return { ok: false, msg: say(user, "Ese bloque ya está cerrado. Puedes anotar el avance, o abrirlo de nuevo.", "That block is already closed. You can note the progress, or open it again.") };
  } else {
    const title = (v.title ?? "").trim();
    if (!title) return { ok: false, msg: say(user, "Ponle un nombre al trabajo que hiciste.", "Give the work you did a name.") };
    const family: Family | null = isFamily(v.family) ? v.family : activityOf(v.activity)?.family ?? null;
    const now = today();
    const task = await db.task.create({ data: { title: title.slice(0, 200), family, activity: activityOf(v.activity)?.key ?? null, assigneeId: user.id, dueDate: now, plannedFor: now, estimateMinutes: clampMinutes(parseWorked(worked) ?? DEFAULT_MINUTES), unplanned: true, ...(await tie(user, v.link)) } });
    taskId = task.id;
    made = say(user, "Quedó en tu día como trabajo no planeado. ", "It is in your day as work that was not planned. ");
  }
  const done = v.close && result
    ? await closeBlock(taskId, { result, worked, text: note, next: v.next ?? "", nextOn: v.nextOn, day: v.moveTo, time: v.moveTime, via })
    : await logProgress(taskId, { worked, text: note, via });
  return { ...done, msg: made + done.msg };
}

// ---------- Mi cierre: the closing of the day and of the week (document §23–§27) ----------

const tallyNums = z.record(z.string().max(30), z.number().int().min(0).max(100000)).refine((o) => Object.keys(o).length <= 20);
const closeDaySchema = z.object({
  /** «¿Hay algo importante que SOLU todavía no sepa?»: optional, in the person's words */
  note: z.string().trim().max(2000).optional(),
  via: z.enum(["VOICE", "TEXT"]).optional(),
  /** keep the note as a to-do for the next working day too */
  todo: z.boolean().optional(),
  figures: tallyNums.optional(),
});
export type CloseDayInput = z.input<typeof closeDaySchema>;

/** The note becomes a to-do of the next working day when the person asks for it (never by itself). */
async function noteTask(user: SessionUser, note: string, kind: "DAY" | "WEEK", from: Date) {
  const day = nextWorkingDay(from);
  const task = await db.task.create({ data: { title: note.split("\n")[0].slice(0, 200), purpose: say(user, kind === "DAY" ? "Lo anotaste al cerrar el día." : "Lo anotaste al cerrar la semana.", kind === "DAY" ? "You noted it when closing the day." : "You noted it when closing the week.") + (note.length > 200 ? ` ${note.slice(0, 280)}` : ""), assigneeId: user.id, dueDate: day, plannedFor: day } });
  return { id: task.id, day };
}

/** «Cerrar el día»: the person closes today, with or without a note. Closing again changes the note; it never asks
 *  for a written account (document §24: «No, cerrar día» closes it as it is). */
export async function closeDay(input: CloseDayInput): Promise<Done> {
  const user = await requireUser();
  const f = closeDaySchema.safeParse(input);
  if (!f.success) return { ok: false, msg: say(user, "No pude guardar el cierre. Revisa lo que escribiste e inténtalo de nuevo.", "I could not save the closing. Check what you wrote and try again.") };
  const v = f.data, day = today(), note = v.note?.trim() || null;
  const prev = await db.workClose.findUnique({ where: { userId_kind_day: { userId: user.id, kind: "DAY", day } } });
  const made = note && v.todo && !prev?.noteTaskId ? await noteTask(user, note, "DAY", day) : null;
  const data = { closedAt: new Date(), note, noteVia: note ? (v.via ?? "TEXT") : null, figures: v.figures ?? undefined, ...(made ? { noteTaskId: made.id } : {}) };
  await db.workClose.upsert({ where: { userId_kind_day: { userId: user.id, kind: "DAY", day } }, create: { userId: user.id, kind: "DAY", day, ...data }, update: data });
  refreshApp();
  return { ok: true, msg: say(user, `Día cerrado.${note ? " SOLU guardó lo que anotaste" : ""}${made ? ` y lo dejó como pendiente para el ${dayText(user, iso(made.day))}` : ""}${note ? "." : ""} Buen trabajo hoy.`, `Day closed.${note ? " SOLU kept what you noted" : ""}${made ? ` and left it as a to-do for ${dayText(user, iso(made.day))}` : ""}${note ? "." : ""} Good work today.`) };
}

/** «Reabrir el día»: the closing goes away (the note stays in the to-do if one was made). */
export async function reopenDay(): Promise<Done> {
  const user = await requireUser();
  await db.workClose.deleteMany({ where: { userId: user.id, kind: "DAY", day: today() } });
  refreshApp();
  return { ok: true, msg: say(user, "El día quedó abierto otra vez.", "The day is open again.") };
}

/** «Cerrar la semana»: like the day, for the week shown. */
export async function closeWeek(w: string, input: CloseDayInput): Promise<Done> {
  const user = await requireUser();
  const f = closeDaySchema.safeParse(input);
  if (!f.success) return { ok: false, msg: say(user, "No pude guardar el cierre. Revisa lo que escribiste e inténtalo de nuevo.", "I could not save the closing. Check what you wrote and try again.") };
  const day = weekOf(w), now = today();
  if (day > now) return { ok: false, msg: say(user, "Esa semana aún no empieza.", "That week has not started yet.") };
  const v = f.data, note = v.note?.trim() || null;
  const prev = await db.workClose.findUnique({ where: { userId_kind_day: { userId: user.id, kind: "WEEK", day } } });
  const made = note && v.todo && !prev?.noteTaskId ? await noteTask(user, note, "WEEK", now) : null;
  // «Lunes de prospección»: the committed and real time of the session and each objective's figures are kept as
  // they are at this moment. They are worked out here, never taken from what the page sent.
  const at = new Date();
  const monday = await freezeMonday(user.id, day, now, at);
  const data = { closedAt: at, note, noteVia: note ? (v.via ?? "TEXT") : null, figures: { ...(v.figures ?? {}), monday }, ...(made ? { noteTaskId: made.id } : {}) };
  await db.workClose.upsert({ where: { userId_kind_day: { userId: user.id, kind: "WEEK", day } }, create: { userId: user.id, kind: "WEEK", day, ...data }, update: data });
  refreshApp();
  return { ok: true, msg: say(user, `Semana cerrada.${note ? " SOLU guardó lo que anotaste" : ""}${made ? ` y lo dejó como pendiente para el ${dayText(user, iso(made.day))}` : ""}${note ? "." : ""}`, `Week closed.${note ? " SOLU kept what you noted" : ""}${made ? ` and left it as a to-do for ${dayText(user, iso(made.day))}` : ""}${note ? "." : ""}`) };
}

/** «Proteger 2 bloques» (an improvement opportunity, document §26–§27): two blocks of an hour for a family, on two
 *  different days of the week given, each in its first free gap. Nothing is placed over the reserve for urgencies. */
export async function protectBlocks(family: string, activity: string | null, w: string): Promise<Done> {
  const user = await requireUser();
  if (!isFamily(family)) return { ok: false, msg: say(user, "No pude leer la familia del bloque.", "I could not read the block's family.") };
  const act = activityOf(activity)?.key ?? null;
  const key = protectKey(family, act, iso(weekOf(w)));
  if (await db.task.count({ where: { assigneeId: user.id, sourceKey: key, status: "OPEN" } })) return { ok: true, msg: say(user, "Ya protegiste esos bloques en esa semana. Míralos en Mi semana.", "You already protected those blocks in that week. See them in My week.") };
  let week = await buildWeek(user, weekOf(w));
  const minutes = 60, made: { day: string; start: number }[] = [];
  const title = act ? say(user, `${activityOf(act)!.es} · tiempo protegido`, `${activityOf(act)!.en} · protected time`) : say(user, "Construir futuro · tiempo protegido", "Build the future · protected time");
  const name = family === "FUTURO" || act ? title : `${es(user) ? FAMILY[family].name.es : FAMILY[family].name.en} · ${say(user, "tiempo protegido", "protected time")}`;
  for (let k = 0; k < 2; k++) {
    if (week.load.free < minutes) break;
    // The second block goes on another day when one has room: first the days after the first block, then before.
    let spot: { day: string; start: number } | null = null;
    if (made[0]) {
      const open = week.days.filter((d) => !d.past && d.workday > 0 && d.day !== made[0].day).map((d) => d.day);
      for (const d of [...open.filter((x) => x > made[0].day), ...open.filter((x) => x < made[0].day)]) {
        const s = placeInWeek(week, minutes, { day: d }, user.workdayMinutes);
        if (s && s.day === d) { spot = s; break; }
      }
    }
    spot ??= placeInWeek(week, minutes, {}, user.workdayMinutes);
    if (!spot) break;
    const day = dayOf(spot.day), when = bogotaTime(day, spot.start);
    const task = await db.task.create({ data: { title: name.slice(0, 200), family, activity: act, sourceKey: key, purpose: say(user, "Lo protegiste desde el cierre de la semana.", "You protected it from the closing of the week."), assigneeId: user.id, dueDate: day, plannedFor: day, scheduledAt: when, estimateMinutes: minutes } });
    await follow(user, { id: task.id, outlookEventId: null }, when, minutes);
    made.push(spot);
    week = { ...week, load: { ...week.load, free: week.load.free - minutes }, blocks: [...week.blocks, { id: task.id, title: name, day: spot.day, start: spot.start, minutes, family, guessed: false, activity: act, purpose: null, done: false, account: null, dealId: null, dealCode: null, refLabel: null, href: null, seriesId: null, inOutlook: false, due: null, from: null, real: 0, timerAt: null, result: null, unplanned: false, accountHref: null, log: [] }] };
  }
  refreshApp();
  if (!made.length) return { ok: false, code: "full", msg: say(user, "Esa semana ya no tiene espacio sin tocar tu reserva para urgencias. Ábrela en Mi semana y decide qué mover.", "That week has no room left without touching your reserve for urgencies. Open it in My week and decide what to move.") };
  return { ok: true, at: { day: made[0].day, start: made[0].start }, msg: say(user, `Protegido: ${made.map((m) => `${dayText(user, m.day)} a las ${hour(m.start)}`).join(" y ")}.`, `Protected: ${made.map((m) => `${dayText(user, m.day)} at ${hour(m.start)}`).join(" and ")}.`) };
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
  if (s.kind === SERIES_KIND) return ownPage(user);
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
  if (s.kind === SERIES_KIND) return ownPage(user);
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

// ---------- Lunes de prospección (owner, 2026-12-22) ----------
// The person's weekly commitment to prospect and plan the week, the session of that week, and the objectives of the
// week. Everything here is the person's own: every write is narrowed to whoever is signed in.

const ownPage = (user: SessionUser): Done => ({ ok: false, msg: say(user, "Este bloque es tu Lunes de prospección: se cambia, se pausa y se reanuda desde su página.", "This block is your Prospecting Monday: change, pause or resume it from its own page.") });
const thisWeek = () => weekStartOf(today());

/** A new commitment from this week on. The row in force is stopped, never rewritten, so the weeks before keep what
 *  was committed then. This week's block follows only while the person has not started it. */
async function applyCommitment(user: SessionUser, startMin: number, minutes: number): Promise<{ from: "this" | "next"; cal?: string }> {
  const now = today(), w0 = weekStartOf(now);
  const [rows, block] = await Promise.all([db.workSeries.findMany({ where: { userId: user.id, kind: SERIES_KIND, endedAt: null } }), sessionTask(user.id, w0)]);
  const fresh = await db.$transaction(async (tx) => {
    await tx.workSeries.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { endedAt: new Date() } });
    return tx.workSeries.create({ data: { userId: user.id, kind: SERIES_KIND, title: say(user, SESSION_TITLE.es, SESSION_TITLE.en), family: "FUTURO", activity: "prospeccion", weekdays: [1], startMin, minutes, startsOn: w0, skipped: rows.flatMap((r) => r.skipped).filter((d) => d >= w0) } });
  });
  // Blocks of later weeks that were already made (the person looked ahead) are made again with the new hours.
  const ahead = await db.task.findMany({ where: { assigneeId: user.id, seriesId: { in: rows.map((r) => r.id) }, seriesDay: { gt: w0 }, status: "OPEN", timerAt: null, entries: { none: { kind: "TIME" } } }, select: { id: true, outlookEventId: true } });
  for (const k of ahead) await unfollow(user, k.outlookEventId);
  if (ahead.length) await db.task.deleteMany({ where: { id: { in: ahead.map((k) => k.id) } } });

  let cal: string | undefined, from: "this" | "next" = "this";
  if (block && blockUntouched(block)) {
    const at = bogotaTime(block.day, Math.min(startMin, 24 * 60 - minutes));
    await db.task.update({ where: { id: block.id }, data: { seriesId: fresh.id, title: fresh.title, plannedFor: block.day, scheduledAt: at, estimateMinutes: minutes } });
    cal = await follow(user, block, at, minutes);
  } else if (block) from = "next";
  else await ensureSeries(user, w0, now);
  // A row that never reached a week of its own (made and replaced in the same week) leaves no history behind.
  const idle = rows.filter((r) => weekStartOf(r.startsOn) >= w0).map((r) => r.id);
  if (idle.length) await db.workSeries.deleteMany({ where: { id: { in: idle }, tasks: { none: {} } } });
  return { from, cal };
}

const commitSchema = z.object({ minutes: z.coerce.number().min(1).max(24 * 60), time: z.string() });

/** «Guardar mi compromiso» / «Cambiar»: how many minutes and from what hour, every Monday. The person decides: SOLU
 *  only suggests 60 minutes at 8:00 and never turns it on by itself. */
export async function saveCommitment(input: { minutes: number | string; time: string }): Promise<Done> {
  const user = await requireUser();
  const f = commitSchema.safeParse(input);
  const start = f.success ? minutesOf(f.data.time) : null;
  if (!f.success || start == null) return { ok: false, msg: say(user, "Escribe los minutos y la hora de inicio, por ejemplo 60 y 08:00.", "Write the minutes and the starting hour, for example 60 and 08:00.") };
  const minutes = clampMinutes(f.data.minutes);
  const cur = (await sessionOf(user.id, thisWeek())).commit;
  if (cur.state === "on" && cur.row.minutes === minutes && cur.row.startMin === start) return { ok: true, msg: say(user, "Tu compromiso ya estaba así.", "Your commitment was already like that.") };
  const r = await applyCommitment(user, start, minutes);
  refreshApp();
  const what = say(user, `${hm(minutes)} cada lunes desde las ${hour(start)}`, `${hm(minutes)} every Monday from ${hour(start)}`);
  return {
    ok: true, cal: r.cal,
    msg: r.from === "next"
      ? say(user, `Guardado: ${what}. La sesión de esta semana ya la empezaste, así que queda como estaba; el cambio vale desde la próxima.`, `Saved: ${what}. You already started this week's session, so it stays as it was; the change applies from next week.`)
      : cur.state === "on" ? say(user, `Guardado: ${what}, desde esta semana. Las semanas anteriores quedan como estaban.`, `Saved: ${what}, from this week. The weeks before stay as they were.`)
      : say(user, `Listo: ${what}. Es tu compromiso; puedes cambiarlo o pausarlo cuando quieras.`, `Done: ${what}. It is your commitment; you can change or pause it whenever you want.`),
  };
}

/** «Pausar»: the block stops appearing from this week until the person resumes it. What was already done stays. */
export async function pauseCommitment(): Promise<Done> {
  const user = await requireUser();
  const w0 = thisWeek();
  const rows = await db.workSeries.findMany({ where: { userId: user.id, kind: SERIES_KIND, endedAt: null, pausedAt: null }, select: { id: true } });
  if (!rows.length) return { ok: false, msg: say(user, "No tienes un compromiso activo que pausar.", "You have no active commitment to pause.") };
  const open = await db.task.findMany({ where: { assigneeId: user.id, seriesId: { in: rows.map((r) => r.id) }, seriesDay: { gte: w0 }, status: "OPEN", timerAt: null, entries: { none: { kind: "TIME" } } }, select: { id: true, outlookEventId: true } });
  for (const k of open) await unfollow(user, k.outlookEventId);
  await db.$transaction([
    db.task.deleteMany({ where: { id: { in: open.map((k) => k.id) } } }),
    db.workSeries.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { pausedAt: new Date() } }),
  ]);
  refreshApp();
  return { ok: true, msg: say(user, "En pausa. No aparece en tus semanas hasta que lo reanudes; lo que ya hiciste se conserva.", "Paused. It stays out of your weeks until you resume it; what you already did is kept.") };
}

/** «Reanudar»: the same minutes and hour, from this week. */
export async function resumeCommitment(): Promise<Done> {
  const user = await requireUser();
  const c = (await sessionOf(user.id, thisWeek())).commit;
  if (c.state !== "paused") return { ok: false, msg: say(user, "Tu compromiso no está en pausa.", "Your commitment is not paused.") };
  const r = await applyCommitment(user, c.row.startMin, c.row.minutes);
  refreshApp();
  return { ok: true, cal: r.cal, msg: say(user, `Reanudado: ${hm(c.row.minutes)} cada lunes desde las ${hour(c.row.startMin)}, desde esta semana.`, `Resumed: ${hm(c.row.minutes)} every Monday from ${hour(c.row.startMin)}, from this week.`) };
}

/** «Empezar la sesión»: the timer of this week's block starts. When its day already passed and the block was never
 *  made (nobody opened SOLU that day), or the person had taken it out, the block is made today. */
export async function startSession(): Promise<Done> {
  const user = await requireUser();
  const now = today(), w0 = weekStartOf(now);
  const s = await sessionOf(user.id, w0, now);
  if (s.commit.state !== "on") return { ok: false, msg: say(user, "Primero define tu compromiso: cuántos minutos y a qué hora.", "First set your commitment: how many minutes and at what hour.") };
  if (s.block?.done) return { ok: false, msg: say(user, "La sesión de esta semana ya está cerrada. Puedes abrirla de nuevo desde el bloque, en Mi semana.", "This week's session is already closed. You can open it again from the block, in My week.") };
  let id = s.block?.id;
  if (!id) {
    const row = s.commit.row;
    if (removedThisWeek(row, w0)) await db.workSeries.update({ where: { id: row.id }, data: { skipped: row.skipped.filter((d) => iso(d) !== iso(w0)) } });
    id = (await db.task.create({ data: { title: say(user, SESSION_TITLE.es, SESSION_TITLE.en), family: "FUTURO", activity: "prospeccion", assigneeId: user.id, dueDate: now, plannedFor: now, estimateMinutes: row.minutes, seriesId: row.id, seriesDay: w0 } })).id;
  }
  return startTimer(id);
}

/** «Ahora no» on the invitation of Hoy: it stays out for four weeks. */
export async function snoozeInvite(): Promise<Done> {
  const user = await requireUser();
  const until = addDays(today(), MONDAY.inviteSnoozeDays);
  await db.workSuggestionMark.upsert({ where: { userId_key: { userId: user.id, key: INVITE_KEY } }, create: { userId: user.id, key: INVITE_KEY, state: "SNOOZED", until }, update: { state: "SNOOZED", until } });
  // No refresh here: the card hides itself and says its one kind line; a refresh would take the card (and the line) away at once.
  return { ok: true, msg: say(user, "De acuerdo. Cuando quieras, lo defines desde Mi semana → Lunes de prospección.", "All right. Whenever you want, set it from My week → Prospecting Monday.") };
}

// ----- Objectives of the week -----

const goalSchema = z.object({ kind: z.string().refine(isGoalKind), text: z.string().trim().max(160).optional(), target: z.coerce.number(), link: z.string().trim().max(160).optional() });
export type GoalInput = z.input<typeof goalSchema>;
const fullWeek = (user: SessionUser): Done => ({ ok: false, msg: say(user, `Ya tienes ${MONDAY.goalsMax} objetivos esta semana. Quita uno antes de añadir otro.`, `You already have ${MONDAY.goalsMax} objectives this week. Remove one before adding another.`) });

/** What an objective is about, from what the person wrote: one of their Needs by its code, a customer or a supplier
 *  by its name. Anything else stays as a note on the objective. */
async function goalRef(user: SessionUser, link: string | undefined) {
  const text = (link ?? "").trim();
  if (!text) return {};
  const code = /^[A-Z]{1,3}-\d{4}-\d{3,}/.exec(text)?.[0];
  if (code) {
    const deal = await db.deal.findFirst({ where: { code }, select: { id: true, code: true, ownerId: true, account: { select: { name: true } } } });
    if (deal && canEdit(user, deal.ownerId)) return { refKind: "DEAL", refId: deal.id, refLabel: `${deal.code} · ${deal.account.name}` };
  }
  const name = text.split(" · ")[0];
  const account = await db.account.findFirst({ where: { name: { equals: name, mode: "insensitive" }, internal: false }, select: { id: true, name: true } });
  if (account) return { refKind: "ACCOUNT", refId: account.id, refLabel: account.name };
  const supplier = await db.supplier.findFirst({ where: { name: { equals: name, mode: "insensitive" } }, select: { id: true, name: true } });
  if (supplier) return { refKind: "SUPPLIER", refId: supplier.id, refLabel: supplier.name };
  return { refLabel: text };
}

/** «Añadir» on one of SOLU's suggestions, or «+ Objetivo propio». Always for the week in course. */
export async function addGoal(input: GoalInput): Promise<Done> {
  const user = await requireUser();
  const f = goalSchema.safeParse(input);
  if (!f.success || !Number.isFinite(f.data.target) || f.data.target < 1) return { ok: false, msg: say(user, "Elige el tipo de objetivo y una meta en número, de 1 en adelante.", "Choose the type of objective and a target number, 1 or more.") };
  const v = f.data, kind = v.kind as keyof typeof GOAL, target = clampTarget(v.target), week = thisWeek();
  const text = (v.text ?? "").trim() || say(user, GOAL[kind].text(target).es, GOAL[kind].text(target).en);
  if (!text) return { ok: false, msg: say(user, "Escribe qué quieres lograr.", "Write what you want to achieve.") };
  if ((await db.workGoal.count({ where: { userId: user.id, week } })) >= MONDAY.goalsMax) return fullWeek(user);
  await db.workGoal.create({ data: { userId: user.id, week, kind, text: text.slice(0, 160), target, ...(await goalRef(user, v.link)) } });
  refreshApp();
  return { ok: true, msg: say(user, "Objetivo añadido a tu semana.", "Objective added to your week.") };
}

/** «Convertir en objetivo» on a line of the session: an objective about that one customer, prospect, supplier or reply. */
export async function lineGoal(key: string): Promise<Done> {
  const user = await requireUser();
  const week = thisWeek();
  const gone: Done = { ok: false, code: "gone", msg: say(user, "Esa línea ya no está: algo cambió desde que abriste la pantalla.", "That line is gone: something changed since you opened the screen.") };
  if (!isId(key) || !listOf(key)) return gone;
  const line = key.startsWith(LIST.quiet.prefix)
    ? await (async () => { const s = (await buildWeek(user, week)).suggestions.find((x) => x.key === key); return s?.accountId ? { ...s, list: "quiet" as const, refKind: "ACCOUNT" as const, refId: s.accountId, refLabel: s.who } : null; })()
    : await sessionLine(user, key);
  if (!line) return gone;
  if (await db.workGoal.count({ where: { userId: user.id, week, sourceKey: key } })) return { ok: true, msg: say(user, "Eso ya es un objetivo de esta semana.", "That is already an objective of this week.") };
  if ((await db.workGoal.count({ where: { userId: user.id, week } })) >= MONDAY.goalsMax) return fullWeek(user);
  const g = goalOfLine(line);
  await db.workGoal.create({ data: { userId: user.id, week, kind: g.kind, text: say(user, GOAL[g.kind].one(g.refLabel).es, GOAL[g.kind].one(g.refLabel).en).slice(0, 160), target: 1, refKind: g.refKind, refId: g.refId, refLabel: g.refLabel.slice(0, 160), sourceKey: key } });
  refreshApp();
  return { ok: true, msg: say(user, "Ahora es un objetivo de tu semana.", "It is now an objective of your week.") };
}

/** The person's own objective of the week in course, or nothing. */
// What a button sends is checked like anything typed: an id that is not a text is simply "not yours".
const isId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length < 200;
const myGoal = async (user: SessionUser, id: string) => (isId(id) ? db.workGoal.findFirst({ where: { id, userId: user.id, week: thisWeek() } }) : null);
const noGoal = (user: SessionUser): Done => ({ ok: false, msg: say(user, "Ese objetivo ya no está en tu semana.", "That objective is no longer in your week.") });

/** «Cambiar»: the words and the target. */
export async function editGoal(id: string, input: { text: string; target: number | string }): Promise<Done> {
  const user = await requireUser();
  const g = await myGoal(user, id);
  if (!g) return noGoal(user);
  const text = String(input?.text ?? "").trim().slice(0, 160), target = Number(input?.target);
  if (!text || !Number.isFinite(target) || target < 1) return { ok: false, msg: say(user, "Escribe el objetivo y una meta en número, de 1 en adelante.", "Write the objective and a target number, 1 or more.") };
  await db.workGoal.update({ where: { id: g.id }, data: { text, target: clampTarget(target) } });
  refreshApp();
  return { ok: true, msg: say(user, "Objetivo guardado.", "Objective saved.") };
}

/** «+1 a mano» / «−1»: what SOLU has no fact for. It is always shown apart, as «marcado a mano». */
export async function bumpGoal(id: string, by: 1 | -1): Promise<Done> {
  const user = await requireUser();
  const g = await myGoal(user, id);
  if (!g) return noGoal(user);
  const manual = Math.max(0, Math.min(MONDAY.targetMax, g.manual + (by === -1 ? -1 : 1)));
  await db.workGoal.update({ where: { id: g.id }, data: { manual } });
  refreshApp();
  return { ok: true, msg: by === -1 ? say(user, "Quitado 1 de lo marcado a mano.", "Removed 1 from what was marked by hand.") : say(user, "Anotado: 1 más, marcado a mano.", "Noted: 1 more, marked by hand.") };
}

export async function removeGoal(id: string): Promise<Done> {
  const user = await requireUser();
  const g = await myGoal(user, id);
  if (!g) return noGoal(user);
  await db.workGoal.delete({ where: { id: g.id } });
  refreshApp();
  return { ok: true, msg: say(user, "Objetivo quitado de tu semana.", "Objective removed from your week.") };
}

// ----- Lines that are not plain suggestions -----

/** A prospect of the person: theirs when it was handed to them, or when they revealed it and nobody else has it. */
async function myProspect(user: SessionUser, id: string) {
  if (!isId(id) || !canProspect(user)) return null;
  const p = await db.prospect.findUnique({ where: { id }, select: { id: true, status: true, contactId: true, ownerId: true, revealedById: true, firstName: true, lastName: true } });
  return p && (canManageAll(user) || (p.ownerId ?? p.revealedById) === user.id) ? p : null;
}
const noProspect = (user: SessionUser): Done => ({ ok: false, msg: say(user, "Ese prospecto ya no está entre los tuyos.", "That prospect is no longer among yours.") });

/** «Descartar» on a prospect: the same «Descartar» of Mercado → Explorar prospectos. It can be brought back there. */
export async function dismissProspect(id: string): Promise<Done> {
  const user = await requireUser();
  const p = await myProspect(user, id);
  if (!p || p.status !== "NEW" || p.contactId) return noProspect(user);
  await db.prospect.update({ where: { id: p.id }, data: { status: "DISMISSED", decidedAt: new Date(), decidedById: user.id } });
  refreshApp();
  return { ok: true, msg: say(user, "Descartado. Sigue en Mercado → Explorar prospectos, entre los descartados, por si quieres traerlo de vuelta.", "Dismissed. It stays in Market → Explore prospects, among the dismissed ones, in case you want it back.") };
}

/** «Pasar a…»: another person who prospects explores it from now on. */
export async function passProspect(id: string, toId: string): Promise<Done> {
  const user = await requireUser();
  const p = await myProspect(user, id);
  const to = isId(toId) ? await db.user.findFirst({ where: { id: toId, active: true, role: { in: PROSPECT_ROLES as never[] } }, select: { id: true, name: true } }) : null;
  if (!p || p.status !== "NEW") return noProspect(user);
  if (!to || to.id === (p.ownerId ?? p.revealedById)) return { ok: false, msg: say(user, "Elige a quién se lo pasas.", "Choose who you hand it to.") };
  await db.prospect.update({ where: { id: p.id }, data: { ownerId: to.id, ownerName: to.name } });
  refreshApp();
  return { ok: true, msg: say(user, `Listo: ahora lo explora ${to.name}. Lo verá en su sesión, con tu nombre.`, `Done: ${to.name} explores it now. They will see it in their session, with your name.`) };
}

/** «Ya la atendí» on a reply: the person's word that it was answered outside SOLU. It leaves the list, and an
 *  objective of answering emails shows it as marked by hand. */
export async function attendReply(key: string): Promise<Done> {
  const user = await requireUser();
  if (!isId(key) || !key.startsWith(LIST.mail.prefix) || !(await sessionLine(user, key))) return { ok: false, code: "gone", msg: say(user, "Esa respuesta ya no está en tu lista.", "That reply is no longer in your list.") };
  const data = { state: "ATTENDED", until: null, tone: "attn", toName: null, createdAt: new Date() };
  await db.workSuggestionMark.upsert({ where: { userId_key: { userId: user.id, key } }, create: { userId: user.id, key, ...data }, update: data });
  refreshApp();
  return { ok: true, msg: say(user, "Anotado: ya la atendiste. Si tienes un objetivo de responder correos, cuenta como marcada a mano.", "Noted: you already attended it. If you have an objective of answering emails, it counts as marked by hand.") };
}

// ----- Lunes de prospección · the review of the week (inside «Cierre de la semana») -----

/** An objective of the person in a week that already started: the review also reaches the weeks gone. */
const reviewGoal = async (user: SessionUser, id: string) => (isId(id) ? db.workGoal.findFirst({ where: { id, userId: user.id, week: { lte: thisWeek() } } }) : null);
const noReviewGoal = (user: SessionUser): Done => ({ ok: false, msg: say(user, "Ese objetivo ya no está entre los tuyos.", "That objective is no longer among yours.") });
const resultSchema = z.object({ result: z.string().refine(isGoalResult), note: z.string().trim().max(500).optional() });

/** «Confirmar»: how the objective ended, in the person's own word, and what happened when they want to say it.
 *  SOLU only proposes; this is what stays. */
export async function confirmGoal(id: string, input: { result: string; note?: string }): Promise<Done> {
  const user = await requireUser();
  const g = await reviewGoal(user, id);
  if (!g) return noReviewGoal(user);
  const f = resultSchema.safeParse(input);
  if (!f.success) return { ok: false, msg: say(user, "Elige cómo quedó el objetivo: cumplido, parcial o no cumplido. Lo que pasó cabe en 500 letras.", "Choose how the objective ended: met, partly met or not met. What happened fits in 500 characters.") };
  const result = f.data.result as GoalResult, note = f.data.note?.trim() || null;
  await db.workGoal.update({ where: { id: g.id }, data: { result, resultNote: note, resultAt: new Date() } });
  refreshApp();
  return { ok: true, msg: say(user, `Confirmado: «${g.text}» quedó como ${GOAL_RESULT[result].name.es.toLowerCase()}.`, `Confirmed: "${g.text}" ended as ${GOAL_RESULT[result].name.en.toLowerCase()}.`) };
}

/** «Pasar al lunes siguiente»: what was left becomes an objective of the next week and keeps where it comes from.
 *  Only what was partly met or not met, and only once. */
export async function carryGoal(id: string): Promise<Done> {
  const user = await requireUser();
  const g = await reviewGoal(user, id);
  if (!g) return noReviewGoal(user);
  const review = await mondayReview(user.id, g.week, today());
  const row = review.goals.find((x) => x.id === g.id);
  if (!row) return noReviewGoal(user);
  const weekName = (w: string) => dayText(user, w);
  if (row.carriedTo) return { ok: true, msg: say(user, `Ya está entre tus objetivos de la semana del ${weekName(row.carriedTo)}.`, `It is already among your objectives of the week of ${weekName(row.carriedTo)}.`) };
  if (!row.canCarry) {
    return (row.result ?? row.proposed) === "MET"
      ? { ok: false, msg: say(user, "Ese objetivo quedó cumplido: no queda nada por pasar.", "That objective was met: there is nothing left to pass on.") }
      : { ok: false, msg: say(user, "Primero confirma cómo quedó este objetivo; después puedes pasar lo que faltó.", "First confirm how this objective ended; then you can pass on what was left.") };
  }
  const to = new Date(`${review.carryTo}T00:00:00.000Z`);
  if ((await db.workGoal.count({ where: { userId: user.id, week: to } })) >= MONDAY.goalsMax) return { ok: false, msg: say(user, `La semana del ${weekName(review.carryTo)} ya tiene ${MONDAY.goalsMax} objetivos. Quita uno allí antes de pasar otro.`, `The week of ${weekName(review.carryTo)} already has ${MONDAY.goalsMax} objectives. Remove one there before passing another.`) };
  const next = carriedGoal(g, row.progress.total, es(user));
  await db.workGoal.create({ data: { userId: user.id, week: to, kind: g.kind, text: next.text, target: next.target, refKind: g.refKind, refId: g.refId, refLabel: g.refLabel, sourceKey: g.sourceKey, fromGoalId: g.id } });
  refreshApp();
  return { ok: true, msg: say(user, `Listo: «${next.text}» pasa a tus objetivos de la semana del ${weekName(review.carryTo)}, con meta ${next.target}. Allí dirá de qué semana viene.`, `Done: "${next.text}" goes on to your objectives of the week of ${weekName(review.carryTo)}, with target ${next.target}. There it will say which week it comes from.`) };
}

/** «Deshacer» on an objective that went on: it is taken back while the person has not worked on it there. */
export async function uncarryGoal(id: string): Promise<Done> {
  const user = await requireUser();
  const g = await reviewGoal(user, id);
  if (!g) return noReviewGoal(user);
  const next = await db.workGoal.findFirst({ where: { userId: user.id, fromGoalId: g.id } });
  if (!next) return { ok: true, msg: say(user, "Ese objetivo no estaba en otra semana.", "That objective was not in another week.") };
  if (next.manual > 0 || next.result || (await db.workGoal.count({ where: { userId: user.id, fromGoalId: next.id } }))) {
    return { ok: false, msg: say(user, "En su nueva semana ese objetivo ya tiene avance marcado o un resultado, así que se queda allí. Puedes quitarlo desde Lunes de prospección.", "In its new week that objective already has progress marked or a result, so it stays there. You can remove it from Prospecting Monday.") };
  }
  await db.workGoal.delete({ where: { id: next.id } });
  refreshApp();
  return { ok: true, msg: say(user, "Deshecho: ese objetivo ya no pasa a otra semana.", "Undone: that objective no longer goes on to another week.") };
}
