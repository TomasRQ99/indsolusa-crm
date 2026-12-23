import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { buildDayMail, dayMailFrom, dayMailHour, getDayMailSettings, lastDayMailRound } from "@/lib/day-mail";
import { DAY_MAIL_PATH } from "@/lib/day-mail-rules";
import { makeI18n } from "@/lib/i18n";
import { isSamplePerson } from "@/lib/panorama";
import { canManageAll } from "@/lib/permissions";
import { eveningMailOn } from "@/lib/sales-insight";
import { getWeekMailSettings } from "@/lib/week-mail";
import { WEEK_MAIL_PATH } from "@/lib/week-mail-rules";
import { sendMine, setMine, setTeam } from "./actions";

// CORREO DE LA TARDE (owner, 2026-12-23). The email SOLU sends each person at the closing hour of a working day,
// shown here exactly as it would go out now: the person sees it before it ever reaches their mailbox, sends it to
// themselves, and stops or resumes their own. Gerencia and Dirección Comercial turn it on or off for everyone.

export default async function CorreoTardePage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; ancho?: string }> }) {
  const [sp, user] = await Promise.all([searchParams, requireUser()]);
  const i = makeI18n(user.lang);
  const { t } = i;
  const [built, on, hour, settings, last, week] = await Promise.all([buildDayMail(user, "look"), eveningMailOn(), dayMailHour(), getDayMailSettings(), lastDayMailRound(), getWeekMailSettings()]);
  // «Mi semana por correo» takes this email's place on the person's last working day of the week, when it is on
  // for the team and the person has not stopped it.
  const weekly = week.value.own && !week.value.off.includes(user.id);
  const from = dayMailFrom();
  const sample = isSamplePerson(user.email);
  const stopped = settings.value.off.includes(user.id);
  const manager = canManageAll(user);
  const phone = sp.ancho === "tel";
  // Links inside the letter open in a new tab, so this screen stays where it is.
  const doc = built.mail.html.replace("<head>", '<head><base target="_blank">');

  const okMsg: Record<string, string> = {
    mio: t(`Enviado a ${user.email}. Revisa tu bandeja de entrada.`, `Sent to ${user.email}. Check your inbox.`),
    recibir: t("Vuelves a recibir el correo de la tarde.", "You receive the evening email again."),
    "no-recibir": t("Ya no recibes el correo de la tarde. Puedes verlo aquí cuando quieras.", "You no longer receive the evening email. You can see it here whenever you like."),
    on: t(`Correo de la tarde encendido para todo el equipo: sale los días hábiles a las ${hour}.`, `Evening email turned on for the whole team: it goes out on working days at ${hour}.`),
    off: t("Correo de la tarde apagado para todo el equipo.", "Evening email turned off for the whole team."),
  };
  const errMsg: Record<string, string> = {
    ejemplo: t("Las personas de ejemplo no reciben correos.", "Sample people do not receive emails."),
    vacio: t("Hoy SOLU no tiene nada que contarte, así que no hay correo que enviar.", "SOLU has nothing to tell you today, so there is no email to send."),
    correo: t("No se pudo enviar. Inténtalo de nuevo en unos minutos.", "It could not be sent. Try again in a few minutes."),
    permiso: t("Lo encienden o apagan Gerencia y la Dirección Comercial.", "Management and the Commercial Director turn it on or off."),
  };

  return (
    <>
      <div className="ph">
        <div>
          <div className="crumb"><Link href="/mi-dia">{t("Hoy", "Today")}</Link></div>
          <h1>{t("Correo de la tarde", "Evening email")}</h1>
          <p>{t("Al cierre de cada día hábil SOLU te escribe un correo con tu día: lo que planeaste y cerraste, lo que movió tu día, lo que quedó abierto, por dónde empezar mañana y, si tienes presupuesto, cómo vas y qué atender primero. Abajo está el de hoy, tal como saldría en este momento.", "At the close of each working day SOLU writes you an email with your day: what you planned and closed, what your day moved, what is still open, where to start tomorrow and, if you have a budget, how you stand and what to attend to first. Below is today's, exactly as it would go out right now.")}</p>
        </div>
      </div>
      {sp.ok && okMsg[sp.ok] && <div className="note okn" role="status">{okMsg[sp.ok]}</div>}
      {sp.err && errMsg[sp.err] && <div className="note risk" role="alert">{errMsg[sp.err]}</div>}

      <section className="card" id="envio">
        <div className="bhead"><h2>{t("Cómo y cuándo llega", "How and when it arrives")}</h2></div>
        <dl className="pan-dl">
          <dt>{t("Para todo el equipo", "For the whole team")}</dt>
          <dd>
            {on ? <span className="sig ok">{t("Encendido", "On")}</span> : <span className="sig wait">{t("Apagado", "Off")}</span>}{" "}
            {on ? t("SOLU lo envía solo cada día hábil.", "SOLU sends it by itself every working day.") : t("Mientras esté apagado no sale ningún correo automático; aquí lo puedes ver y enviártelo a ti.", "While it is off no automatic email goes out; here you can see it and send it to yourself.")}
            {manager
              ? <form action={setTeam.bind(null, !on)} className="pan-f"><button type="submit" className="secondary sm">{on ? t("Apagar el correo de la tarde", "Turn the evening email off") : t("Encender el correo de la tarde", "Turn the evening email on")}</button></form>
              : <span className="src"> {t("Lo encienden o apagan Gerencia y la Dirección Comercial.", "Management and the Commercial Director turn it on or off.")}</span>}
          </dd>
          <dt>{t("Cuándo sale", "When it goes out")}</dt>
          <dd>
            {t(`Los días hábiles a las ${hour} (hora de Colombia), una vez por día. Es la «Hora del cierre diario de gestión» de la empresa.`, `On working days at ${hour} (Colombia time), once a day. It is the company's “Daily management close time”.`)}
            {weekly && <>{" "}{t("El último día hábil de tu semana recibes «Mi semana por correo» en lugar de este: un solo correo ese día.", "On the last working day of your week you receive “My week by email” instead of this one: one email that day.")}{" "}<Link href={WEEK_MAIL_PATH}>{t("Ver Mi semana por correo", "See My week by email")}</Link></>}
          </dd>
          <dt>{t("A quién", "To whom")}</dt>
          <dd>{t("A cada persona que trabaja en SOLU y tiene algo que contar ese día: bloques planeados, tiempo registrado, resultados, pendientes o un presupuesto. Si no hay nada, o la persona tiene una ausencia aprobada, ese día no sale. Cada quien recibe solo el suyo.", "To each person who works in SOLU and has something to tell that day: planned blocks, time on record, results, to-dos or a budget. With nothing to tell, or with an approved absence, it does not go out that day. Each person receives only their own.")}</dd>
          <dt>{t("Desde dónde", "From where")}</dt>
          <dd>{from ? t(`Sale desde ${from} y te llega a ${user.email}.`, `It goes out from ${from} and reaches you at ${user.email}.`) : t("Este servidor no tiene configurado el correo de la empresa.", "This server has no company mailbox configured.")}</dd>
          <dt>{t("Tu correo", "Your email")}</dt>
          <dd>
            {sample ? t("Las personas de ejemplo no reciben correos.", "Sample people do not receive emails.") : stopped ? t("Lo tienes apagado: no te llega, aunque esté encendido para el equipo.", "You turned it off: it does not reach you, even when it is on for the team.") : on ? t("Lo recibes cada día hábil.", "You receive it every working day.") : t("Lo recibirás cuando se encienda para el equipo.", "You will receive it once it is turned on for the team.")}
            {!sample && <form action={setMine.bind(null, stopped)} className="pan-f"><button type="submit" className="secondary sm">{stopped ? t("Volver a recibirlo por correo", "Receive it by email again") : t("Dejar de recibirlo por correo", "Stop receiving it by email")}</button></form>}
          </dd>
          {last?.doneAt && <><dt>{t("Último envío automático", "Last automatic email")}</dt><dd>{i.date(last.doneAt)}</dd></>}
        </dl>
        <p className="src">{t("Todo sale de lo registrado en SOLU; lo que no está registrado no aparece. Es un correo interno: ningún cliente lo recibe.", "Everything comes from what is recorded in SOLU; what is not recorded does not show. It is an internal email: no customer receives it.")}</p>
      </section>

      <section className="card" id="vista">
        <div className="bhead">
          <h2>{t("Tu correo de hoy", "Your email today")}</h2>
          <span className="grow" />
          <nav className="seg" aria-label={t("Ancho de la vista", "Preview width")}>
            <Link href={`${DAY_MAIL_PATH}#vista`} className={!phone ? "on" : undefined} aria-current={!phone ? "true" : undefined}>{t("Computador", "Computer")}</Link>
            <Link href={`${DAY_MAIL_PATH}?ancho=tel#vista`} className={phone ? "on" : undefined} aria-current={phone ? "true" : undefined}>{t("Teléfono", "Phone")}</Link>
          </nav>
        </div>
        {built.empty ? (
          <p className="small">{t("Hoy SOLU no tiene nada que contarte: no hay bloques planeados, tiempo registrado, resultados, pendientes ni presupuesto. Un día así no sale correo.", "SOLU has nothing to tell you today: no planned blocks, time on record, results, to-dos or budget. On a day like this no email goes out.")}</p>
        ) : (
          <>
            {built.away && <p className="note">{t("Hoy tienes una ausencia aprobada: el correo automático no sale. Esto es lo que diría.", "You have an approved absence today: the automatic email does not go out. This is what it would say.")}</p>}
            <dl className="pan-dl">
              <dt>{t("Asunto", "Subject")}</dt>
              <dd><b>{built.mail.subject}</b></dd>
            </dl>
            <iframe title={t("Tu correo de hoy", "Your email today")} srcDoc={doc} sandbox="allow-popups allow-popups-to-escape-sandbox" style={{ display: "block", width: phone ? 390 : "100%", maxWidth: "100%", height: 760, border: "1px solid var(--line)", borderRadius: 8, background: "#f3f5f8" }} />
            <div className="pan-btns" style={{ marginTop: 12 }}>
              <form action={sendMine}><button type="submit" disabled={sample}>{t("Enviármelo ahora", "Send it to me now")}</button></form>
            </div>
            <p className="src">{t("«Enviármelo ahora» lo manda solo a tu correo, con lo que SOLU tiene registrado en este momento, y no cuenta como el envío automático del día. Aquí las prioridades salen de las reglas de SOLU o de las que ya preparaste hoy; el envío automático las prepara de nuevo.", "“Send it to me now” sends it only to your own address, with what SOLU has on record at this moment, and does not count as the day's automatic email. Here the priorities come from SOLU's rules or from the ones you already prepared today; the automatic email prepares them again.")}</p>
          </>
        )}
      </section>
    </>
  );
}
