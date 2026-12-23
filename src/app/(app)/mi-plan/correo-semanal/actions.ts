"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { today } from "@/lib/domain";
import { sendMail } from "@/lib/mail";
import { isSamplePerson } from "@/lib/panorama";
import { isGerencia } from "@/lib/permissions";
import { refreshApp } from "@/lib/revalidate";
import { buildWeekMail, changeWeekMailSettings, sendWeekMail, weekPerson } from "@/lib/week-mail";
import { WEEK_MAIL_OWN, WEEK_MAIL_PATH, sendState, weekMailLate } from "@/lib/week-mail-rules";
import { iso, weekStartOf } from "@/lib/week-rules";

// Mi semana por correo · what a person does by hand: receive the email of their week now, and stop or resume their
// own. Gerencia turns it on or off for everyone and decides what to do with a send that is uncertain or failed.
// Nothing here writes to a customer. Nobody can read or receive another person's email: «Enviármelo ahora» goes
// only to the address of whoever presses it, and «Volver a enviar» sends a person their own, to their own address.

const go = (qs: string): never => redirect(`${WEEK_MAIL_PATH}?${qs}`);

/** «Enviármelo ahora»: this week's email, as it stands at this moment, to the person's own mailbox. It is a test:
 *  it does not count as the week's automatic email and leaves no record of a send. */
export async function sendMine() {
  const user = await requireUser();
  if (isSamplePerson(user.email)) go("err=ejemplo");
  const p = await weekPerson(user.id);
  if (!p) return go("err=correo");
  const day = today();
  const b = await buildWeekMail(p, weekStartOf(day), day);
  if (b.empty) go("err=vacio");
  try {
    await sendMail({ to: { address: user.email, name: user.name }, subject: b.mail.subject, text: b.mail.text, html: b.mail.html, senderName: "SOLU" });
  } catch { go("err=correo"); }
  go("ok=mio");
}

/** «Dejar de recibirlo por correo» / «Volver a recibirlo por correo»: only the person's own email. */
export async function setMine(on: boolean) {
  const user = await requireUser();
  await changeWeekMailSettings((s) => ({ ...s, off: on ? s.off.filter((id) => id !== user.id) : [...new Set([...s.off, user.id])] }), user.name, on ? "Vuelve a recibir Mi semana por correo" : "Deja de recibir Mi semana por correo");
  refreshApp();
  go(on ? "ok=recibir" : "ok=no-recibir");
}

/** Gerencia: the email for everyone. It starts off. */
export async function setTeam(on: boolean) {
  const user = await requireUser();
  if (!isGerencia(user)) go("err=permiso");
  await changeWeekMailSettings((s) => ({ ...s, own: on, by: user.name, at: new Date().toISOString() }), user.name, on ? "Enciende Mi semana por correo para todo el equipo" : "Apaga Mi semana por correo para todo el equipo");
  refreshApp();
  go(on ? "ok=on" : "ok=off");
}

/** The send Gerencia is deciding about: it must be one that is uncertain or failed. */
async function openSend(id: string) {
  const row = await db.weekMailSend.findFirst({ where: { id, kind: WEEK_MAIL_OWN } });
  if (!row) return null;
  const state = sendState(row, new Date());
  return state === "UNCERTAIN" || state === "FAILED" ? row : null;
}

/** Gerencia, on a send that is uncertain or failed: «Volver a enviar». The person gets the email of their own week,
 *  as it stands now, at their own address. Only while that week is still going. */
export async function resend(id: string) {
  const user = await requireUser();
  if (!isGerencia(user)) go("err=permiso");
  const row = await openSend(id);
  if (!row) return go("err=envio#envios");
  const week = iso(row.week);
  if (weekMailLate(week, new Date())) go("err=tarde#envios");
  const r = await sendWeekMail(row.userId, week, new Date(), { by: user.name });
  refreshApp();
  go(r === "sent" ? "ok=reenviado#envios" : r === "uncertain" ? "err=incierto#envios" : r === "stopped" ? "err=detenido#envios" : r === "off" ? "err=apagado#envios" : "err=reenvio#envios");
}

/** Gerencia, on a send that is uncertain or failed: «Dejar así». Nothing is sent; the record keeps who decided. */
export async function leave(id: string) {
  const user = await requireUser();
  if (!isGerencia(user)) go("err=permiso");
  const row = await openSend(id);
  if (!row) return go("err=envio#envios");
  await db.weekMailSend.updateMany({ where: { id: row.id, updatedAt: row.updatedAt }, data: { reviewedByName: user.name, reviewedAt: new Date(), review: "LEFT", ...(row.status === "SENDING" ? { status: "UNCERTAIN" } : {}) } });
  refreshApp();
  go("ok=dejado#envios");
}
