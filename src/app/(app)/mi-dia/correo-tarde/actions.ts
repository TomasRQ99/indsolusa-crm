"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { buildDayMail, changeDayMailSettings } from "@/lib/day-mail";
import { DAY_MAIL_PATH } from "@/lib/day-mail-rules";
import { sendMail } from "@/lib/mail";
import { isSamplePerson } from "@/lib/panorama";
import { canManageAll } from "@/lib/permissions";
import { refreshApp } from "@/lib/revalidate";

// Correo de la tarde · what a person does by hand: receive today's email now, and stop or resume their own.
// Gerencia and Dirección Comercial turn it on or off for everyone. Nothing here writes to a customer, and nobody
// can send another person's email: «Enviármelo ahora» goes only to the address of whoever presses it.

const go = (qs: string): never => redirect(`${DAY_MAIL_PATH}?${qs}`);

/** «Enviármelo ahora»: today's email, as it stands at this moment, to the person's own mailbox. It does not count
 *  as the day's automatic email. */
export async function sendMine() {
  const user = await requireUser();
  if (isSamplePerson(user.email)) go("err=ejemplo");
  const b = await buildDayMail(user, "look");
  if (b.empty) go("err=vacio");
  try {
    await sendMail({ to: { address: user.email, name: user.name }, subject: b.mail.subject, text: b.mail.text, html: b.mail.html, senderName: "SOLU" });
  } catch { go("err=correo"); }
  go("ok=mio");
}

/** «Dejar de recibirlo por correo» / «Volver a recibirlo por correo»: only the person's own email. */
export async function setMine(on: boolean) {
  const user = await requireUser();
  await changeDayMailSettings((s) => ({ ...s, off: on ? s.off.filter((id) => id !== user.id) : [...new Set([...s.off, user.id])] }), user.name, on ? "Vuelve a recibir el correo de la tarde" : "Deja de recibir el correo de la tarde");
  refreshApp();
  go(on ? "ok=recibir" : "ok=no-recibir");
}

/** Gerencia and Dirección Comercial: the email for everyone (the same switch «Cumplimiento y radar» shows). */
export async function setTeam(on: boolean) {
  const user = await requireUser();
  if (!canManageAll(user)) go("err=permiso");
  await db.salesBudgetSetting.upsert({ where: { id: "main" }, create: { id: "main", eveningMail: on, updatedByName: user.name }, update: { eveningMail: on, updatedByName: user.name } });
  refreshApp();
  go(on ? "ok=on" : "ok=off");
}
