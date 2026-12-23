import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDayMailSettings } from "@/lib/day-mail";
import { addDays, today } from "@/lib/domain";
import { makeI18n } from "@/lib/i18n";
import { isSamplePerson } from "@/lib/panorama";
import { isGerencia } from "@/lib/permissions";
import { eveningMailOn } from "@/lib/sales-insight";
import { buildWeekMail, getWeekMailSettings, lastWeekMailRound, myWeekMails, sentWeekMail, weekMailFrom, weekMailHour, weekPerson, weekSends, type WeekSend } from "@/lib/week-mail";
import { SEND_TEXT, WEEK_MAIL_NAME, WEEK_MAIL_PATH, weekMailLate, weekSpan } from "@/lib/week-mail-rules";
import { iso, weekStartOf } from "@/lib/week-rules";
import { leaderReportFor } from "@/lib/week-report";
import { WEEK_REPORT_NAME } from "@/lib/week-report-rules";
import { leave, resend, sendMine, setMine, setTeam } from "./actions";

// MI SEMANA POR CORREO (owner, 2026-12-23, Email 1). The email SOLU sends each person on their last working day of
// the week, shown here exactly as it would go out now: the person sees it before it ever reaches their mailbox,
// sends it to themselves, and stops or resumes their own. Gerencia turns it on or off for everyone and sees how
// each send of the week went (names and states only, never the content of anybody's email). An email that went out
// stays as it was: the person opens their own earlier ones here, exactly as they left.

const SIG = { SENT: "ok", SENDING: "info", UNCERTAIN: "attn", FAILED: "risk" } as const;

export default async function CorreoSemanalPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; ancho?: string; w?: string }> }) {
  const [sp, user] = await Promise.all([searchParams, requireUser()]);
  const i = makeI18n(user.lang);
  const { t, es } = i;
  const day = today(), week = weekStartOf(day), now = new Date();
  const boss = isGerencia(user);
  const [me, settings, hour, last, dayOn, dayOff] = await Promise.all([weekPerson(user.id), getWeekMailSettings(), weekMailHour(), lastWeekMailRound(), eveningMailOn(), getDayMailSettings().then((d) => d.value.off.includes(user.id))]);
  // An earlier week is shown only when ITS email went out to the signed-in person: the read is by their own id.
  const [earlier, old] = await Promise.all([myWeekMails(user.id), me && sp.w ? sentWeekMail(me, sp.w) : Promise.resolve(null)]);
  const [built, sends, before] = await Promise.all([
    me && !old ? buildWeekMail(me, week, day, { insteadOfDay: false }) : Promise.resolve(null),
    boss ? weekSends(week, now) : Promise.resolve([] as WeekSend[]),
    boss ? weekSends(addDays(week, -7), now) : Promise.resolve([] as WeekSend[]),
  ]);
  const on = settings.value.own;
  // «Lo que recibe tu líder»: only while the team's weekly report is on and someone receives this person's.
  const lr = await leaderReportFor(user.id, iso(week)).catch(() => null);
  const lrWho = lr ? new Intl.ListFormat(es ? "es" : "en", { style: "long", type: "conjunction" }).format([...lr.names, ...(lr.gerencia ? [t("Gerencia", "Management")] : [])]) : "";
  const lrMany = lr ? lr.names.length + (lr.gerencia ? 1 : 0) > 1 : false;
  const from = weekMailFrom();
  const sample = isSamplePerson(user.email);
  const stopped = settings.value.off.includes(user.id);
  const phone = sp.ancho === "tel";
  const name = es ? WEEK_MAIL_NAME.es : WEEK_MAIL_NAME.en;
  // Links inside the letter open in a new tab, so this screen stays where it is.
  const doc = (old ?? built)?.mail.html.replace("<head>", '<head><base target="_blank">') ?? "";
  const qs = (o: { w?: string | null; tel?: boolean }) => { const q = [o.w ? `w=${o.w}` : "", o.tel ? "ancho=tel" : ""].filter(Boolean).join("&"); return `${WEEK_MAIL_PATH}${q ? `?${q}` : ""}#vista`; };
  const shownWeek = old && sp.w ? sp.w : null;
  const dayLong = (d: string) => new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
  const at = (d: Date) => new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Bogota" }).format(d);
  const lastDay = built?.lastDay ?? null;
  const instead = dayOn && !dayOff;

  const okMsg: Record<string, string> = {
    mio: t(`Enviado a ${user.email}. Revisa tu bandeja de entrada.`, `Sent to ${user.email}. Check your inbox.`),
    recibir: t("Vuelves a recibir el correo de tu semana.", "You receive the email of your week again."),
    "no-recibir": t("Ya no recibes el correo de tu semana. Tu semana sigue aquí cuando quieras verla.", "You no longer receive the email of your week. Your week stays here whenever you want to see it."),
    on: t(`«${name}» encendido para todo el equipo: a cada persona le sale el último día hábil de su semana a las ${hour}.`, `“${name}” turned on for the whole team: each person gets it on the last working day of their week at ${hour}.`),
    off: t(`«${name}» apagado para todo el equipo.`, `“${name}” turned off for the whole team.`),
    reenviado: t("Enviado de nuevo. La persona lo recibe en su correo.", "Sent again. The person receives it in their mailbox."),
    dejado: t("Se dejó así: no se envió nada.", "Left as it is: nothing was sent."),
  };
  const errMsg: Record<string, string> = {
    ejemplo: t("Las personas de ejemplo no reciben correos.", "Sample people do not receive emails."),
    vacio: t("Esta semana SOLU no tiene nada que contarte, así que no hay correo que enviar.", "SOLU has nothing to tell you this week, so there is no email to send."),
    correo: t("No se pudo enviar. Inténtalo de nuevo en unos minutos.", "It could not be sent. Try again in a few minutes."),
    permiso: t("Esto lo hace Gerencia.", "Management does this."),
    envio: t("Ese envío ya no está pendiente de revisar.", "That send is no longer waiting for a decision."),
    tarde: t("Esa semana ya terminó: el correo no se envía tarde. La persona puede ver su semana en SOLU.", "That week is over: the email is not sent late. The person can see their week in SOLU."),
    incierto: t("El servicio de correo tampoco confirmó esta vez. Sigue en «No se sabe si salió».", "The mail service did not confirm this time either. It stays as “Unknown whether it went out”."),
    detenido: t("Esa persona dejó de recibir este correo: no se le envía.", "That person stopped this email: it is not sent to them."),
    apagado: t(`«${name}» está apagado para el equipo: enciéndelo antes de volver a enviar.`, `“${name}” is off for the team: turn it on before sending again.`),
    reenvio: t("No se pudo enviar de nuevo. Queda en el registro para volver a intentarlo.", "It could not be sent again. It stays in the record to try once more."),
  };

  const sendList = (label: string, rows: WeekSend[], weekIso: string) => {
    const n = (s: WeekSend["state"]) => rows.filter((r) => r.state === s).length;
    const late = weekMailLate(weekIso, now);
    return (
      <div className="wm-week">
        <h3>{label}</h3>
        {rows.length === 0 ? (
          <p className="small">{t("Aún no hay envíos registrados de esta semana.", "There are no sends on record for this week yet.")}</p>
        ) : (
          <>
            <p className="small">{[
              t(`${n("SENT")} ${n("SENT") === 1 ? "enviado" : "enviados"}`, `${n("SENT")} sent`),
              ...(n("SENDING") ? [t(`${n("SENDING")} enviando`, `${n("SENDING")} sending`)] : []),
              ...(n("UNCERTAIN") ? [t(`${n("UNCERTAIN")} que no se sabe si ${n("UNCERTAIN") === 1 ? "salió" : "salieron"}`, `${n("UNCERTAIN")} unknown whether ${n("UNCERTAIN") === 1 ? "it" : "they"} went out`)] : []),
              ...(n("FAILED") ? [t(`${n("FAILED")} que no ${n("FAILED") === 1 ? "salió" : "salieron"}`, `${n("FAILED")} that did not go out`)] : []),
            ].join(" · ")}</p>
            <ul className="wm-sends">
              {rows.map((r) => {
                const open = (r.state === "UNCERTAIN" || r.state === "FAILED") && r.review !== "LEFT";
                return (
                  <li key={r.id}>
                    <b>{r.name}</b>
                    <span className={`sig ${SIG[r.state]}`}>{es ? SEND_TEXT[r.state].es : SEND_TEXT[r.state].en}</span>
                    <span className="src">{at(r.at)}{r.attempts > 1 ? t(` · ${r.attempts} intentos`, ` · ${r.attempts} tries`) : ""}</span>
                    {r.state === "UNCERTAIN" && <span className="small wm-why">{t("El servicio de correo no confirmó si salió. SOLU no lo repite solo, para que la persona no lo reciba dos veces.", "The mail service did not confirm whether it went out. SOLU does not repeat it by itself, so the person does not get it twice.")}</span>}
                    {r.state === "FAILED" && <span className="small wm-why">{t(`No salió${r.attempts >= 3 ? " después de 3 intentos" : "; SOLU lo intenta de nuevo en unos minutos"}.`, `It did not go out${r.attempts >= 3 ? " after 3 tries" : "; SOLU tries again in a few minutes"}.`)}</span>}
                    {r.review && <span className="small wm-why">{r.review === "LEFT" ? t(`${r.reviewedByName} decidió dejarlo así.`, `${r.reviewedByName} decided to leave it as it is.`) : t(`${r.reviewedByName} lo envió de nuevo.`, `${r.reviewedByName} sent it again.`)}</span>}
                    {open && (
                      <span className="wm-acts">
                        {!late && <form action={resend.bind(null, r.id)}><button type="submit" className="secondary sm">{t("Volver a enviar", "Send again")}</button></form>}
                        <form action={leave.bind(null, r.id)}><button type="submit" className="secondary sm">{t("Dejar así", "Leave as it is")}</button></form>
                        {late && <span className="src">{t("La semana ya terminó: no se envía tarde.", "The week is over: it is not sent late.")}</span>}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    );
  };

  return (
    <>
      <div className="ph">
        <div>
          <div className="crumb"><Link href="/mi-dia">{t("Mi día", "My day")}</Link> · <Link href="/mi-plan">{t("Mi semana", "My week")}</Link></div>
          <h1>{name}</h1>
          <p>{t("El último día hábil de tu semana SOLU te escribe un correo con tu semana: tus objetivos, tu sesión del lunes, lo que produjo la semana frente a tu propio promedio, tu tiempo, lo que necesita tu atención, oportunidades, algo que hiciste bien con una mejora, y lo que viene. Abajo está el de esta semana, tal como saldría en este momento.", "On the last working day of your week SOLU writes you an email with your week: your objectives, your Monday session, what the week produced against your own average, your time, what needs your attention, opportunities, something you did well with one improvement, and what is coming. Below is this week's, exactly as it would go out right now.")}</p>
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
            {on ? t("SOLU lo envía solo, una vez por semana.", "SOLU sends it by itself, once a week.") : t("Mientras esté apagado no sale ningún correo automático; aquí lo puedes ver y enviártelo a ti.", "While it is off no automatic email goes out; here you can see it and send it to yourself.")}
            {boss
              ? <form action={setTeam.bind(null, !on)} className="pan-f"><button type="submit" className="secondary sm">{on ? t("Apagar Mi semana por correo", "Turn My week by email off") : t("Encender Mi semana por correo", "Turn My week by email on")}</button></form>
              : <span className="src"> {t("Lo enciende o apaga Gerencia.", "Management turns it on or off.")}</span>}
            {settings.value.by && settings.value.at && <span className="src pan-foot">{t(`Último cambio: ${settings.value.by}, ${at(new Date(settings.value.at))}.`, `Last change: ${settings.value.by}, ${at(new Date(settings.value.at))}.`)}</span>}
          </dd>
          <dt>{t("Cuándo sale", "When it goes out")}</dt>
          <dd>
            {t(`El último día hábil de tu semana a las ${hour} (hora de Colombia), una vez por semana. Si el viernes es festivo o tienes una ausencia aprobada, sale tu último día de trabajo de esa semana.`, `On the last working day of your week at ${hour} (Colombia time), once a week. If Friday is a holiday or you have an approved absence, it goes out on your last day at work that week.`)}{" "}
            <b>{lastDay ? t(`Esta semana: ${dayLong(lastDay)}.`, `This week: ${dayLong(lastDay)}.`) : t("Esta semana no tienes días hábiles, así que no sale.", "You have no working day this week, so it does not go out.")}</b>
          </dd>
          <dt>{t("A quién", "To whom")}</dt>
          <dd>{t("A cada persona que trabaja en SOLU y tiene algo registrado esa semana. Si no hay nada que contar, o la persona está ausente toda la semana, no sale. Cada quien recibe solo el suyo, una sola vez.", "To each person who works in SOLU and has something on record that week. With nothing to tell, or with the person away the whole week, it does not go out. Each person receives only their own, once.")}</dd>
          <dt>{t("Ese día", "That day")}</dt>
          <dd>{t("El día que te sale este correo no te llega el «Correo de la tarde»: un solo correo ese día.", "On the day this email goes out you do not get the “Evening email”: one email that day.")}{" "}<Link href="/mi-dia/correo-tarde">{t("Ver Correo de la tarde", "See Evening email")}</Link></dd>
          <dt>{t("Desde dónde", "From where")}</dt>
          <dd>{from ? t(`Sale desde ${from} y te llega a ${user.email}.`, `It goes out from ${from} and reaches you at ${user.email}.`) : t("Este servidor no tiene configurado el correo de la empresa.", "This server has no company mailbox configured.")}</dd>
          <dt>{t("Tu correo", "Your email")}</dt>
          <dd>
            {sample ? t("Las personas de ejemplo no reciben correos.", "Sample people do not receive emails.") : stopped ? t("Lo tienes apagado: no te llega, aunque esté encendido para el equipo.", "You turned it off: it does not reach you, even when it is on for the team.") : on ? t("Lo recibes una vez por semana.", "You receive it once a week.") : t("Lo recibirás cuando se encienda para el equipo.", "You will receive it once it is turned on for the team.")}
            {!sample && <form action={setMine.bind(null, stopped)} className="pan-f"><button type="submit" className="secondary sm">{stopped ? t("Volver a recibirlo por correo", "Receive it by email again") : t("Dejar de recibirlo por correo", "Stop receiving it by email")}</button></form>}
          </dd>
          {lr && (
            <>
              <dt>{t("Lo que recibe tu líder", "What your leader receives")}</dt>
              <dd>
                {t(`Aparte de este correo, ${lrWho} ${lrMany ? "reciben" : "recibe"} cada semana «${WEEK_REPORT_NAME.es}», que incluye tu semana. Este correo, el tuyo, no lo recibe nadie más.`, `Apart from this email, ${lrWho} ${lrMany ? "receive" : "receives"} “${WEEK_REPORT_NAME.en}” each week, which includes your week. This email, yours, is received by nobody else.`)}{" "}
                <Link href={lr.path}>{t("Ver lo que reciben de mí", "See what they receive about me")}</Link>
              </dd>
            </>
          )}
          {last?.doneAt && <><dt>{t("Último envío automático", "Last automatic email")}</dt><dd>{i.date(last.doneAt)}</dd></>}
        </dl>
        <p className="src">{t("Todo sale de lo registrado en SOLU; lo que no está registrado no aparece. Es un correo interno y solo tuyo: nadie más recibe tu correo ni lo ve en esta pantalla. No usa IA.", "Everything comes from what is recorded in SOLU; what is not recorded does not show. It is an internal email and only yours: nobody else receives your email or sees it on this screen. It uses no AI.")}</p>
      </section>

      <section className="card" id="vista">
        <div className="bhead wm-head">
          <h2>{shownWeek ? t(`Tu semana ${weekSpan(shownWeek, true).short}, como salió`, `Your week, ${weekSpan(shownWeek, false).short}, as it went out`) : t("Tu semana, como saldría ahora", "Your week, as it would go out now")}</h2>
          <span className="grow" />
          <nav className="seg" aria-label={t("Ancho de la vista", "Preview width")}>
            <Link href={qs({ w: shownWeek })} className={!phone ? "on" : undefined} aria-current={!phone ? "true" : undefined}>{t("Computador", "Computer")}</Link>
            <Link href={qs({ w: shownWeek, tel: true })} className={phone ? "on" : undefined} aria-current={phone ? "true" : undefined}>{t("Teléfono", "Phone")}</Link>
          </nav>
        </div>
        {old && shownWeek ? (
          <>
            <p className="note">{t(`Este es el correo que te salió el ${at(old.sentAt)}, con lo que SOLU tenía registrado en ese momento. Lo que cambió después no aparece aquí.`, `This is the email that went out to you on ${at(old.sentAt)}, with what SOLU had on record at that moment. What changed afterwards does not show here.`)}{" "}<Link href={qs({ tel: phone })}>{t("Volver a esta semana", "Back to this week")}</Link></p>
            <dl className="pan-dl">
              <dt>{t("Asunto", "Subject")}</dt>
              <dd><b>{old.mail.subject}</b></dd>
              <dt>{t("Semana", "Week")}</dt>
              <dd>{weekSpan(shownWeek, es).long}</dd>
            </dl>
            <iframe title={t("Tu semana, como salió", "Your week, as it went out")} srcDoc={doc} sandbox="allow-popups allow-popups-to-escape-sandbox" style={{ display: "block", width: phone ? 390 : "100%", maxWidth: "100%", height: 820, border: "1px solid var(--line)", borderRadius: 8, background: "#f6f8fb" }} />
          </>
        ) : !built || built.empty ? (
          <p className="small">{t("Esta semana SOLU no tiene nada que contarte: no hay bloques, tiempo registrado, resultados, objetivos, pendientes ni oportunidades. Una semana así no sale correo.", "SOLU has nothing to tell you this week: no blocks, time on record, results, objectives, to-dos or opportunities. In a week like this no email goes out.")}</p>
        ) : (
          <>
            {!lastDay && <p className="note">{t("Esta semana no tienes días hábiles: el correo automático no sale. Esto es lo que diría.", "You have no working day this week: the automatic email does not go out. This is what it would say.")}</p>}
            {lastDay && instead && lastDay === iso(day) && <p className="note">{t("Hoy es el último día hábil de tu semana: cuando este correo sale, incluye una línea que dice que reemplaza al «Correo de la tarde».", "Today is the last working day of your week: when this email goes out, it carries a line saying that it replaces the “Evening email”.")}</p>}
            <dl className="pan-dl">
              <dt>{t("Asunto", "Subject")}</dt>
              <dd><b>{built.mail.subject}</b></dd>
              <dt>{t("Semana", "Week")}</dt>
              <dd>{weekSpan(iso(week), es).long}</dd>
            </dl>
            <iframe title={t("Tu semana, como saldría ahora", "Your week, as it would go out now")} srcDoc={doc} sandbox="allow-popups allow-popups-to-escape-sandbox" style={{ display: "block", width: phone ? 390 : "100%", maxWidth: "100%", height: 820, border: "1px solid var(--line)", borderRadius: 8, background: "#f6f8fb" }} />
            <div className="pan-btns" style={{ marginTop: 12 }}>
              <form action={sendMine}><button type="submit" disabled={sample}>{t("Enviármelo ahora", "Send it to me now")}</button></form>
            </div>
            <p className="src">{t("«Enviármelo ahora» lo manda solo a tu correo, con lo que SOLU tiene registrado en este momento. Es una prueba: no cuenta como el envío automático de la semana.", "“Send it to me now” sends it only to your own address, with what SOLU has on record at this moment. It is a test: it does not count as the week's automatic email.")}</p>
          </>
        )}
        {earlier.length > 0 && (
          <div className="wm-week" id="anteriores">
            <h3>{t("Correos anteriores", "Earlier emails")}</h3>
            <p className="small">{t("Cada correo queda guardado como salió. Solo tú puedes abrir los tuyos.", "Each email is kept as it went out. Only you can open your own.")}</p>
            <ul className="wm-sends">
              {earlier.map((x) => (
                <li key={x.week}>
                  {x.week === shownWeek
                    ? <b aria-current="true">{t(`Semana ${weekSpan(x.week, true).short}`, `Week of ${weekSpan(x.week, false).short}`)}</b>
                    : <Link href={qs({ w: x.week, tel: phone })}>{t(`Semana ${weekSpan(x.week, true).short}`, `Week of ${weekSpan(x.week, false).short}`)}</Link>}
                  <span className="src">{t(`salió el ${at(x.sentAt)}`, `went out on ${at(x.sentAt)}`)}</span>
                  {x.week === shownWeek && <span className="src">{t("· es el que ves arriba", "· the one shown above")}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {boss && (
        <section className="card" id="envios">
          <div className="bhead"><h2>{t("Envíos automáticos", "Automatic sends")}</h2></div>
          <p className="small">{t("A quién le salió el correo de su semana y cómo le fue a cada envío. Aquí solo se ven nombres y estados: el correo de cada persona es solo suyo. Si un envío queda en duda, SOLU no lo repite solo: tú decides.", "Who got the email of their week and how each send went. Only names and states show here: each person's email is theirs alone. If a send is in doubt, SOLU does not repeat it by itself: you decide.")}</p>
          {sendList(t(`Esta semana · ${weekSpan(iso(week), es).short}`, `This week · ${weekSpan(iso(week), es).short}`), sends, iso(week))}
          {before.length > 0 && sendList(t(`Semana anterior · ${weekSpan(iso(addDays(week, -7)), es).short}`, `Previous week · ${weekSpan(iso(addDays(week, -7)), es).short}`), before, iso(addDays(week, -7)))}
        </section>
      )}
    </>
  );
}
