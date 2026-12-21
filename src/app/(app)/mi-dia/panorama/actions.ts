"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { isGerencia } from "@/lib/permissions";
import { sendMail } from "@/lib/mail";
import { refreshApp } from "@/lib/revalidate";
import { appUrl, buildPanorama, changePanSettings, getPanSettings, isSamplePerson, leadersOf } from "@/lib/panorama";
import { panoramaMail } from "@/lib/panorama-rules";

// Mi panorama · what a person does by hand: receive it now, share it with whoever leads them, and turn their own
// daily email off or on. Gerencia turns the two automatic emails off or on for everyone. Nothing here writes to a
// customer.

const go = (qs: string): never => redirect(`/mi-dia/panorama?${qs}#correo`);

/** «Enviármelo ahora»: today's panorama to the person's own mailbox. */
export async function sendMine() {
  const user = await requireUser();
  if (isSamplePerson(user.email)) go("err=ejemplo");
  const pan = await buildPanorama(user.id, user.lang);
  if (!pan || pan.empty) go("err=vacio");
  const s = (await getPanSettings()).value;
  const leaders = s.weekly ? (await leadersOf(user.id)).map((l) => l.name) : null;
  const m = panoramaMail(pan!, { toName: user.name, lang: user.lang, url: appUrl(), leaders });
  try {
    await sendMail({ to: { address: user.email, name: user.name }, subject: m.subject, text: m.text, html: m.html, senderName: "SOLU" });
  } catch { go("err=correo"); }
  go("ok=mio");
}

/** «Compartir con mi líder ahora»: the same panorama, today, to whoever gets it every week. */
export async function shareWithLeader() {
  const user = await requireUser();
  const leaders = await leadersOf(user.id);
  if (!leaders.length) go("err=lider");
  let sent = 0;
  for (const l of leaders) {
    const pan = await buildPanorama(user.id, l.lang);
    if (!pan || pan.empty) go("err=vacio");
    const m = panoramaMail(pan!, { toName: l.name, lang: l.lang, url: appUrl(), sharedBy: user.name, leaders: null });
    try {
      await sendMail({ to: { address: l.email, name: l.name }, subject: m.subject, text: m.text, html: m.html, senderName: "SOLU" });
      sent++;
    } catch { /* the next leader still gets it */ }
  }
  if (!sent) go("err=correo");
  go(`ok=lider&n=${sent}`);
}

/** «Dejar de recibirlo por correo» / «Volver a recibirlo por correo»: only the person's own daily email. */
export async function setMyMail(on: boolean) {
  const user = await requireUser();
  await changePanSettings((s) => ({ ...s, off: on ? s.off.filter((id) => id !== user.id) : [...new Set([...s.off, user.id])] }), user.name, on ? "Vuelve a recibir su panorama por correo" : "Deja de recibir su panorama por correo");
  refreshApp();
  go(on ? "ok=recibir" : "ok=no-recibir");
}

/** Gerencia: the two automatic emails, for everyone. */
export async function setRound(fd: FormData) {
  const user = await requireUser();
  if (!isGerencia(user)) go("err=permiso");
  const daily = fd.get("daily") === "on", weekly = fd.get("weekly") === "on";
  await changePanSettings((s) => ({ ...s, daily, weekly, roundBy: user.name, roundAt: new Date().toISOString() }), user.name, `Envío diario ${daily ? "encendido" : "apagado"}; envío semanal al líder ${weekly ? "encendido" : "apagado"}`);
  refreshApp();
  go("ok=envios");
}
