"use server";

import { redirect } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { addDays, today } from "@/lib/domain";
import { fDay } from "@/lib/fd";
import { isSamplePerson } from "@/lib/panorama";
import { isGerencia } from "@/lib/permissions";
import { refreshApp } from "@/lib/revalidate";
import { changeWeekMailSettings } from "@/lib/week-mail";
import { sendState } from "@/lib/week-mail-rules";
import { personReportView, sendTeamReport, sendTeamTest, weekOf } from "@/lib/week-report";
import { WEEK_MAIL_TEAM, WEEK_REPORT_NAME, WEEK_REPORT_PATH, personReportPath, talkPoints, teamReportLate, type MeetingPoints } from "@/lib/week-report-rules";
import { iso } from "@/lib/week-rules";

// Informe semanal de mi equipo · what is done by hand. Gerencia turns the report on or off, sends itself a test and
// decides what to do with a send that is uncertain or failed. Whoever receives the report about a person may prepare
// a conversation with them from its points; nothing is created until they confirm the form.
// Every permission is checked here again, on the server: an address or a form never widens what a person may do.

const go = (qs: string): never => redirect(`${WEEK_REPORT_PATH}?${qs}`);

/** Gerencia: the report for every leader. It starts off. */
export async function setTeamReport(on: boolean) {
  const user = await requireUser();
  if (!isGerencia(user)) go("err=permiso");
  await changeWeekMailSettings((s) => ({ ...s, team: on, teamBy: user.name, teamAt: new Date().toISOString() }), user.name, on ? `Enciende ${WEEK_REPORT_NAME.es}` : `Apaga ${WEEK_REPORT_NAME.es}`);
  refreshApp();
  go(on ? "ok=on" : "ok=off");
}

/** Gerencia: «Enviármelo ahora». The report as it reads at this moment, only to their own address. A test: it
 *  leaves no record, keeps nothing and does not count as the week's send. */
export async function sendTest() {
  const user = await requireUser();
  if (!isGerencia(user)) go("err=permiso");
  if (isSamplePerson(user.email)) go("err=ejemplo");
  const r = await sendTeamTest({ id: user.id, role: user.role, name: user.name, lang: user.lang, email: user.email });
  go(r === "sent" ? "ok=prueba#vista" : r === "empty" ? "err=vacio#vista" : "err=correo#vista");
}

/** The send Gerencia is deciding about: it must be one of this report that is uncertain or failed. */
async function openSend(id: string) {
  const row = await db.weekMailSend.findFirst({ where: { id, kind: WEEK_MAIL_TEAM } });
  if (!row) return null;
  const state = sendState(row, new Date());
  return state === "UNCERTAIN" || state === "FAILED" ? row : null;
}

/** Gerencia, on a send that is uncertain or failed: «Volver a enviar». The leader gets the report of their own
 *  people, at their own address. Only during the week after the one reported. */
export async function resendTeam(id: string) {
  const user = await requireUser();
  if (!isGerencia(user)) go("err=permiso");
  const row = await openSend(id);
  if (!row) return go("err=envio#envios");
  const week = iso(row.week);
  if (teamReportLate(week, new Date())) go("err=tarde#envios");
  const r = await sendTeamReport(row.userId, week, new Date(), { by: user.name });
  refreshApp();
  go(r === "sent" ? "ok=reenviado#envios" : r === "uncertain" ? "err=incierto#envios" : r === "off" ? "err=apagado#envios" : "err=reenvio#envios");
}

/** Gerencia, on a send that is uncertain or failed: «Dejar así». Nothing is sent; the record keeps who decided. */
export async function leaveTeam(id: string) {
  const user = await requireUser();
  if (!isGerencia(user)) go("err=permiso");
  const row = await openSend(id);
  if (!row) return go("err=envio#envios");
  await db.weekMailSend.updateMany({ where: { id: row.id, updatedAt: row.updatedAt }, data: { reviewedByName: user.name, reviewedAt: new Date(), review: "LEFT", ...(row.status === "SENDING" ? { status: "UNCERTAIN" } : {}) } });
  refreshApp();
  go("ok=dejado#envios");
}

/**
 * «Preparar conversación»: a one-on-one in EQUIPO between whoever reads the report and the person, with the points
 * ticked in the form as its agenda. Only someone who receives the report about that person may create it (their
 * leader on record, or Gerencia), never the person themselves, and only when the form is confirmed.
 * The points are read again from the report on the server: the form only says which ones.
 */
export async function prepareConversation(personId: string, week: string, fd: FormData) {
  const user = await requireUser();
  const back = personReportPath(personId, weekOf(week) ? week : null);
  const v = weekOf(week) ? await personReportView(user, personId, week) : null;
  if (!v || v.as === "self" || !v.report) redirect(`${WEEK_REPORT_PATH}?err=permiso`);
  const on = fDay(fd, "on"), T = today();
  if (!on || on < T || on > addDays(T, 90)) redirect(`${back}&err=fecha#conversacion`);
  const ticked = new Set(fd.getAll("p").map(String));
  const points = talkPoints(v!.report!, user.lang === "EN" ? "EN" : "ES").filter((p) => ticked.has(p.key)).map((p) => ({ kind: p.kind, label: p.label, text: p.text }));
  if (!points.length) redirect(`${back}&err=puntos#conversacion`);
  const plan = await db.developmentPlan.findFirst({ where: { userId: personId, status: "ACTIVE" }, select: { id: true } });
  const kept: MeetingPoints = { v: 1, week: v!.week, points };
  const m = await db.developmentMeeting.create({ data: { userId: personId, withId: user.id, kind: "ONE_ON_ONE", scheduledOn: on!, planId: plan?.id ?? null, points: kept as unknown as Prisma.InputJsonValue, createdByName: user.name } });
  refreshApp();
  redirect(`/equipo/reuniones/${m.id}?ok=programada`);
}
