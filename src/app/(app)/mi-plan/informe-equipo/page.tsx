import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { aiConfigured } from "@/lib/ai";
import { makeI18n } from "@/lib/i18n";
import { getPanSettings, isSamplePerson } from "@/lib/panorama";
import { isGerencia } from "@/lib/permissions";
import { getWeekMailSettings, weekMailFrom } from "@/lib/week-mail";
import { SEND_TEXT, WEEK_MAIL_NAME, WEEK_MAIL_PATH, weekSpan } from "@/lib/week-mail-rules";
import { lastTeamRounds, lastWeek, prepState, recipientsOf, reportScope, reportWeeks, teamReportView, teamSends, weekOf, type TeamSend } from "@/lib/week-report";
import { REPORT, WEEK_REPORT_NAME, WEEK_REPORT_PATH, nextReportDay, personReportPath, prepAhead, reportDayOf, teamReportLate, type AiState } from "@/lib/week-report-rules";
import { leaveTeam, resendTeam, sendTest, setTeamReport } from "./actions";

// INFORME SEMANAL DE MI EQUIPO (owner, 2026-12-23, Email 2). The report SOLU sends, on the first working day of the
// week, to whoever leads people and to Gerencia: the team in one minute and one section per person, to prepare the
// conversation with each one. Here the reader sees the same report in SOLU, opens each person's full report and
// reads earlier weeks. Gerencia turns it on or off, previews it, sends itself a test and sees how each send went.
// What is shown is decided on the server from the signed-in person alone: nobody sees a report about themselves
// here (theirs is on their own page), and nobody sees the people of another leader.

const SIG = { SENT: "ok", SENDING: "info", UNCERTAIN: "attn", FAILED: "risk" } as const;

export default async function InformeEquipoPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; ancho?: string; w?: string; previa?: string }> }) {
  const [sp, user] = await Promise.all([searchParams, requireUser()]);
  const i = makeI18n(user.lang);
  const { t, es } = i;
  const now = new Date();
  const boss = isGerencia(user);
  const last = lastWeek(now);
  const [settings, scope, mine, pan, rounds] = await Promise.all([getWeekMailSettings(), reportScope(user), recipientsOf(user.id), getPanSettings(), boss ? lastTeamRounds() : Promise.resolve(null)]);
  const weeks = await reportWeeks(scope.ids);
  // An earlier week is shown only when a report of it is kept about one of the reader's people.
  const week = sp.w && weekOf(sp.w) && (sp.w === last || weeks.includes(sp.w)) ? sp.w : last;
  const preview = sp.previa === "1" && week === last;
  const lastStart = weekOf(last)!;
  const [view, sends, prep] = await Promise.all([
    scope.ids.length ? teamReportView(user, week, now, { preview }) : Promise.resolve(null),
    boss ? teamSends(lastStart, now) : Promise.resolve([] as TeamSend[]),
    boss ? prepState(lastStart) : Promise.resolve(null),
  ]);
  const on = settings.value.team;
  const from = weekMailFrom();
  const sample = isSamplePerson(user.email);
  const phone = sp.ancho === "tel";
  const name = es ? WEEK_REPORT_NAME.es : WEEK_REPORT_NAME.en;
  const ownName = es ? WEEK_MAIL_NAME.es : WEEK_MAIL_NAME.en;
  const ai = aiConfigured();
  // Links inside the letter open in a new tab, so this screen stays where it is.
  const doc = view?.mail?.html.replace("<head>", '<head><base target="_blank">') ?? "";
  const qs = (o: { w?: string | null; tel?: boolean; previa?: boolean }) => { const q = [o.w && o.w !== last ? `w=${o.w}` : "", o.previa ? "previa=1" : "", o.tel ? "ancho=tel" : ""].filter(Boolean).join("&"); return `${WEEK_REPORT_PATH}${q ? `?${q}` : ""}#vista`; };
  const dayLong = (d: string) => new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
  const at = (d: Date) => new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Bogota" }).format(d);
  const next = nextReportDay(now);
  const span = weekSpan(week, es);
  const AI_WORD: Record<AiState, [string, string, "ai" | "wait" | "attn" | "dash"]> = {
    AI: ["Con sugerencia de IA", "With AI suggestion", "ai"], RULES: ["Reglas fijas de SOLU", "SOLU's fixed rules", "wait"], FAILED: ["La IA no respondió: reglas fijas", "The AI did not answer: fixed rules", "attn"],
    OFF: ["IA apagada: reglas fijas", "AI off: fixed rules", "wait"], FEW: ["Todavía no hay datos suficientes", "Not enough data yet", "dash"], AWAY: ["Fuera la mayor parte de la semana", "Away most of the week", "dash"],
    PREVIEW: ["Vista previa: reglas fijas", "Preview: fixed rules", "dash"],
  };

  const okMsg: Record<string, string> = {
    on: t(`«${name}» encendido. El próximo sale el ${dayLong(next)} a las ${REPORT.hour}:00.`, `“${name}” turned on. The next one goes out on ${dayLong(next)} at ${REPORT.hour}:00.`),
    off: t(`«${name}» apagado: no sale ningún informe automático.`, `“${name}” turned off: no automatic report goes out.`),
    prueba: t(`Enviado solo a ${user.email}. Es una prueba: no cuenta como el envío de la semana.`, `Sent only to ${user.email}. It is a test: it does not count as the week's send.`),
    reenviado: t("Enviado de nuevo. La persona lo recibe en su correo.", "Sent again. The person receives it in their mailbox."),
    dejado: t("Se dejó así: no se envió nada.", "Left as it is: nothing was sent."),
  };
  const errMsg: Record<string, string> = {
    permiso: t("No tienes permiso para esto.", "You don't have permission for this."),
    ejemplo: t("Las personas de ejemplo no reciben correos.", "Sample people do not receive emails."),
    vacio: t("No hay a nadie sobre quien informarte, así que no hay correo que enviar.", "There is nobody to report to you about, so there is no email to send."),
    correo: t("No se pudo enviar. Inténtalo de nuevo en unos minutos.", "It could not be sent. Try again in a few minutes."),
    envio: t("Ese envío ya no está pendiente de revisar.", "That send is no longer waiting for a decision."),
    tarde: t("Ya pasó la semana de ese informe: no se envía tarde. Se puede leer en SOLU.", "The week of that report is over: it is not sent late. It can be read in SOLU."),
    incierto: t("El servicio de correo tampoco confirmó esta vez. Sigue en «No se sabe si salió».", "The mail service did not confirm this time either. It stays as “Unknown whether it went out”."),
    apagado: t(`«${name}» está apagado: enciéndelo antes de volver a enviar.`, `“${name}” is off: turn it on before sending again.`),
    reenvio: t("No se pudo enviar de nuevo. Queda en el registro para volver a intentarlo.", "It could not be sent again. It stays in the record to try once more."),
  };
  const late = teamReportLate(last, now);
  const n = (s: TeamSend["state"]) => sends.filter((r) => r.state === s).length;
  const prepLine = prep && prep.total > 0
    ? [
      t(`${prep.total} ${prep.total === 1 ? "informe preparado" : "informes preparados"}`, `${prep.total} ${prep.total === 1 ? "report prepared" : "reports prepared"}`),
      ...(Object.entries(prep.by) as [AiState, number][]).map(([k, v]) => `${es ? AI_WORD[k][0] : AI_WORD[k][1]}: ${v}`),
    ].join(" · ")
    : null;

  return (
    <>
      <div className="ph">
        <div>
          <div className="crumb"><Link href="/mi-dia">{t("Mi día", "My day")}</Link> · <Link href="/mi-plan">{t("Mi semana", "My week")}</Link></div>
          <h1>{name}</h1>
          <p>{t("El primer día hábil de cada semana SOLU envía, a quien lidera personas y a Gerencia, un informe para preparar la conversación con cada una: los hechos de su semana, algo para reconocer, una o dos sugerencias y dos o tres preguntas. Aquí se lee el mismo informe, el informe completo de cada persona y las semanas anteriores.", "On the first working day of each week SOLU sends whoever leads people, and Management, a report to prepare the conversation with each one: the facts of their week, something to recognise, one or two suggestions and two or three questions. The same report is read here, with each person's full report and the earlier weeks.")}</p>
        </div>
      </div>
      {sp.ok && okMsg[sp.ok] && <div className="note okn" role="status">{okMsg[sp.ok]}</div>}
      {sp.err && errMsg[sp.err] && <div className="note risk" role="alert">{errMsg[sp.err]}</div>}

      <section className="card" id="envio">
        <div className="bhead"><h2>{t("Cómo y cuándo llega", "How and when it arrives")}</h2></div>
        <dl className="pan-dl">
          <dt>{t("El informe", "The report")}</dt>
          <dd>
            {on ? <span className="sig ok">{t("Encendido", "On")}</span> : <span className="sig wait">{t("Apagado", "Off")}</span>}{" "}
            {on ? t("SOLU lo envía solo, una vez por semana.", "SOLU sends it by itself, once a week.") : t("Mientras esté apagado no sale ningún informe y la IA no se usa. Aquí se puede ver la vista previa.", "While it is off no report goes out and the AI is not used. The preview can be seen here.")}
            {boss
              ? <form action={setTeamReport.bind(null, !on)} className="pan-f"><button type="submit" className="secondary sm">{on ? t("Apagar el informe del equipo", "Turn the team report off") : t("Encender el informe del equipo", "Turn the team report on")}</button></form>
              : <span className="src"> {t("Lo enciende o apaga Gerencia.", "Management turns it on or off.")}</span>}
            {settings.value.teamBy && settings.value.teamAt && <span className="src pan-foot">{t(`Último cambio: ${settings.value.teamBy}, ${at(new Date(settings.value.teamAt))}.`, `Last change: ${settings.value.teamBy}, ${at(new Date(settings.value.teamAt))}.`)}</span>}
            <span className="src pan-foot">{t(`Se enciende aparte de «${ownName}», el correo que cada persona recibe de su propia semana.`, `It is turned on separately from “${ownName}”, the email each person receives about their own week.`)} <Link href={WEEK_MAIL_PATH}>{t(`Abrir ${ownName}`, `Open ${ownName}`)}</Link></span>
          </dd>
          <dt>{t("Cuándo sale", "When it goes out")}</dt>
          <dd>
            {t(`El primer día hábil de la semana a las ${REPORT.hour}:00 (hora de Colombia), sobre la semana que terminó. Si el lunes es festivo sale el martes; si ese día tienes una ausencia aprobada, sale tu primer día de trabajo de esa semana.`, `On the first working day of the week at ${REPORT.hour}:00 (Colombia time), about the week that ended. If Monday is a holiday it goes out on Tuesday; if you have an approved absence that day, it goes out on your first day at work that week.`)}{" "}
            <b>{t(`Próximo: ${dayLong(next)}.`, `Next: ${dayLong(next)}.`)}</b>
            <span className="src pan-foot">{t(`Los hechos y las sugerencias se preparan ese día desde las ${REPORT.prepHour}:00. Cuando el informe sale, las cifras quedan fijas: quien lidera y la persona leen las mismas.`, `The facts and the suggestions are prepared that day from ${REPORT.prepHour}:00. Once the report goes out the figures are fixed: the leader and the person read the same ones.`)}</span>
          </dd>
          <dt>{t("Quién lo recibe", "Who receives it")}</dt>
          <dd>{t("Gerencia recibe a todas las personas que trabajan en SOLU. Quien lidera personas, incluida Dirección Comercial, recibe solo a las suyas. Nadie recibe un informe sobre sí mismo, y las personas de ejemplo no reciben ni aparecen.", "Management receives everyone who works in SOLU. Whoever leads people, Commercial Direction included, receives only their own. Nobody receives a report about themselves, and sample people neither receive nor appear.")}</dd>
          <dt>{t("Tú", "You")}</dt>
          <dd>
            {scope.ids.length
              ? (scope.kind === "all" ? t(`Recibes a las ${scope.ids.length} personas que trabajan en SOLU.`, `You receive the ${scope.ids.length} people who work in SOLU.`) : t(`Recibes a ${scope.ids.length === 1 ? "la persona que lideras" : `las ${scope.ids.length} personas que lideras`}.`, `You receive ${scope.ids.length === 1 ? "the person you lead" : `the ${scope.ids.length} people you lead`}.`))
              : t("No lideras a nadie en SOLU, así que no recibes este informe.", "You lead nobody in SOLU, so you do not receive this report.")}
            {mine.length > 0 && <span className="src pan-foot">{t(`Sobre ti lo ${mine.length === 1 ? "recibe" : "reciben"} ${new Intl.ListFormat("es", { style: "long", type: "conjunction" }).format(mine.map((m) => m.name))}.`, `About you it is received by ${new Intl.ListFormat("en", { style: "long", type: "conjunction" }).format(mine.map((m) => m.name))}.`)} <Link href={personReportPath(user.id)}>{t("Ver lo que reciben de mí", "See what they receive about me")}</Link></span>}
          </dd>
          <dt>{t("La IA", "The AI")}</dt>
          <dd>
            {ai ? <span className="sig ai">{t("Disponible", "Available")}</span> : <span className="sig wait">{t("Apagada", "Off")}</span>}{" "}
            {t(`SOLU calcula todas las cifras. La IA solo redacta sugerencias y preguntas a partir de esas cifras, y solo sobre quien tiene al menos ${REPORT.minWeeks} semanas de registros propios. No recibe el nombre de la persona, textos de correos, notas, ausencias ni nada de pago. SOLU verifica cada cifra que la IA escribe y descarta lo que no coincide. Lo que escribe se marca como «Sugerencia de IA».`, `SOLU calculates every figure. The AI only writes suggestions and questions from those figures, and only about someone with at least ${REPORT.minWeeks} weeks of their own records. It does not receive the person's name, email text, notes, absences or anything about pay. SOLU checks every figure the AI writes and discards what does not match. What it writes is labelled “AI suggestion”.`)}{" "}
            {!ai && t("Con la IA apagada o si falla, el informe sale igual con las reglas fijas de SOLU, y lo dice.", "With the AI off, or if it fails, the report still goes out with SOLU's fixed rules, and says so.")}
            {boss && <span className="src pan-foot"><Link href="/administracion/ia">{t("Ver el uso y el costo en Administración → Inteligencia artificial", "See use and cost in Administration → Artificial intelligence")}</Link></span>}
          </dd>
          <dt>{t("Qué incluye de cada persona", "What it includes about each person")}</dt>
          <dd>
            {t("Sus objetivos de la semana y cómo quedaron, el tiempo comprometido y real de su sesión del lunes, sus resultados frente a su propio promedio y su meta, las últimas semanas de esos resultados, lo que está en riesgo, cómo planeó su tiempo por familia y lo que las reglas de SOLU le señalaron en su cierre.", "Their objectives of the week and how they ended, the committed and real time of their Monday session, their results against their own average and goal, the last weeks of those results, what is at risk, how they planned their time by family and what SOLU's rules pointed out in their closing.")}{" "}
            <b>{t("Nunca incluye su agenda, sus bloques, los títulos o notas de sus bloques, ni lo que escribe al cerrar su día o su semana.", "It never includes their agenda, their blocks, the titles or notes of their blocks, or what they write when closing their day or their week.")}</b>{" "}
            {t("No tiene puntajes, clasificaciones ni comparaciones entre personas. Cada persona lee en SOLU lo mismo que se recibe sobre ella.", "It has no scores, rankings or comparisons between people. Each person reads in SOLU the same that is received about them.")}
          </dd>
          <dt>{t("Ese día", "That day")}</dt>
          <dd>{pan.value.weekly
            ? t("«Mi panorama» ya no te repite en su correo semanal a las personas que vienen en este informe: recibes un solo correo sobre cada persona, y el informe enlaza su panorama.", "“My outlook” no longer repeats in its weekly email the people who come in this report: you receive one email about each person, and the report links their outlook.")
            : t("El correo semanal de «Mi panorama» a los líderes está apagado, así que este es el único correo del equipo ese día.", "The weekly email of “My outlook” to leaders is off, so this is the only team email that day.")}</dd>
          <dt>{t("Desde dónde", "From where")}</dt>
          <dd>{from ? t(`Sale desde ${from} y te llega a ${user.email}.`, `It goes out from ${from} and reaches you at ${user.email}.`) : t("Este servidor no tiene configurado el correo de la empresa.", "This server has no company mailbox configured.")}</dd>
          {rounds?.send?.doneAt && <><dt>{t("Último envío automático", "Last automatic send")}</dt><dd>{i.date(rounds.send.doneAt)}</dd></>}
        </dl>
        <p className="src">{t("Es un correo interno. Quien lidera evalúa; el informe solo ayuda a preparar la conversación.", "It is an internal email. The leader evaluates; the report only helps prepare the conversation.")}</p>
      </section>

      {scope.ids.length > 0 && (
        <section className="card" id="vista">
          <div className="bhead wm-head">
            <h2>{t(`Semana ${span.short}`, `Week of ${span.short}`)}</h2>
            <span className="grow" />
            <nav className="seg" aria-label={t("Ancho de la vista", "Preview width")}>
              <Link href={qs({ w: week, previa: preview })} className={!phone ? "on" : undefined} aria-current={!phone ? "true" : undefined}>{t("Computador", "Computer")}</Link>
              <Link href={qs({ w: week, previa: preview, tel: true })} className={phone ? "on" : undefined} aria-current={phone ? "true" : undefined}>{t("Teléfono", "Phone")}</Link>
            </nav>
          </div>
          {weeks.filter((w) => w !== last).length > 0 && (
            <p className="wr-weeks">
              <b>{t("Semanas:", "Weeks:")}</b>
              {[last, ...weeks.filter((w) => w !== last)].map((w) => w === week
                ? <span key={w} aria-current="true"><b>{weekSpan(w, es).short}</b></span>
                : <Link key={w} href={qs({ w, tel: phone })}>{weekSpan(w, es).short}</Link>)}
            </p>
          )}
          {!view || (!view.people.length && !preview) ? (
            <>
              <p className="note">{week === last
                ? t(`El informe de esta semana todavía no está preparado. ${!on ? "Mientras el informe esté apagado no se prepara solo." : prepAhead(last, now) ? `Se prepara el ${dayLong(reportDayOf(last))} desde las ${REPORT.prepHour}:00.` : `SOLU no lo preparó a su hora: ese día el informe estaba apagado, o la ronda todavía no ha pasado. El próximo se prepara el ${dayLong(next)} desde las ${REPORT.prepHour}:00.`} Puedes ver cómo se leería con las cifras de este momento.`, `This week's report is not prepared yet. ${!on ? "While the report is off it is not prepared by itself." : prepAhead(last, now) ? `It is prepared on ${dayLong(reportDayOf(last))} from ${REPORT.prepHour}:00.` : `SOLU did not prepare it at its hour: the report was off that day, or the round has not come yet. The next one is prepared on ${dayLong(next)} from ${REPORT.prepHour}:00.`} You can see how it would read with the figures of this moment.`)
                : t("No hay un informe guardado de esa semana.", "There is no report kept for that week.")}</p>
              {week === last && <p><Link className="btn" href={qs({ w: week, previa: true, tel: phone })}>{t("Ver la vista previa", "See the preview")}</Link></p>}
            </>
          ) : !view.people.length ? (
            <p className="small">{t("SOLU no pudo preparar la vista previa de ninguna de tus personas. Inténtalo de nuevo en unos minutos.", "SOLU could not prepare the preview of any of your people. Try again in a few minutes.")}</p>
          ) : (
            <>
              {view.frozenAt
                ? <p className="note">{t(`Este informe salió el ${at(view.frozenAt)}. Desde entonces sus cifras están fijas: lo que cambió después no aparece aquí.`, `This report went out on ${at(view.frozenAt)}. Since then its figures are fixed: what changed afterwards does not show here.`)}</p>
                : view.live
                  ? <p className="note">{t("Vista previa: las cifras son las de este momento, nada queda guardado y la IA todavía no ha escrito sus sugerencias.", "Preview: the figures are the ones of this moment, nothing is kept and the AI has not written its suggestions yet.")}</p>
                  : <p className="note">{t(`Preparado${view.at ? ` el ${at(view.at)}` : ""}; todavía no se ha enviado.`, `Prepared${view.at ? ` on ${at(view.at)}` : ""}; it has not been sent yet.`)}</p>}
              {view.missing.length > 0 && !view.live && week === last && <p className="small">{t(`Falta preparar el de ${view.missing.length === 1 ? "1 persona" : `${view.missing.length} personas`}.`, `The one of ${view.missing.length === 1 ? "1 person" : `${view.missing.length} people`} is still to be prepared.`)} <Link href={qs({ w: week, previa: true, tel: phone })}>{t("Verlas en vista previa", "See them in preview")}</Link></p>}
              <h3 className="wr-h">{t("Informe completo de cada persona", "Each person's full report")}</h3>
              <ul className="wr-people">
                {view.people.map((p) => {
                  const w = AI_WORD[p.report.ai.state];
                  return (
                    <li key={p.id}>
                      <Link href={personReportPath(p.id, week)}>{p.name}</Link>
                      <span className={`sig ${w[2]}`}>{es ? w[0] : w[1]}</span>
                      <span className="grow" />
                      <Link href={`${personReportPath(p.id, week)}#conversacion`}>{t("Preparar conversación", "Prepare conversation")}</Link>
                    </li>
                  );
                })}
              </ul>
              <h3 className="wr-h">{t("El correo, como se lee", "The email, as it reads")}</h3>
              <dl className="pan-dl">
                <dt>{t("Asunto", "Subject")}</dt>
                <dd><b>{view.mail?.subject}</b></dd>
              </dl>
              <iframe title={t("El informe del equipo, como se lee en el correo", "The team report, as it reads in the email")} srcDoc={doc} sandbox="allow-popups allow-popups-to-escape-sandbox" style={{ display: "block", width: phone ? 390 : "100%", maxWidth: "100%", height: 900, border: "1px solid var(--line)", borderRadius: 8, background: "#f6f8fb" }} />
              {boss && week === last && (
                <>
                  <div className="pan-btns" style={{ marginTop: 12 }}>
                    <form action={sendTest}><button type="submit" disabled={sample}>{t("Enviármelo ahora", "Send it to me now")}</button></form>
                  </div>
                  <p className="src">{t("«Enviármelo ahora» lo manda solo a tu correo, como se lee en este momento. Es una prueba: no queda registro, no fija las cifras y no cuenta como el envío de la semana.", "“Send it to me now” sends it only to your own address, as it reads at this moment. It is a test: it leaves no record, does not fix the figures and does not count as the week's send.")}</p>
                </>
              )}
            </>
          )}
        </section>
      )}

      {boss && (
        <section className="card" id="envios">
          <div className="bhead"><h2>{t("Envíos automáticos", "Automatic sends")}</h2></div>
          <p className="small">{t("A quién le salió el informe y cómo le fue a cada envío. Aquí solo se ven nombres y estados. Si un envío queda en duda, SOLU no lo repite solo: tú decides.", "Who got the report and how each send went. Only names and states show here. If a send is in doubt, SOLU does not repeat it by itself: you decide.")}</p>
          <div className="wm-week">
            <h3>{t(`Informe de la semana ${weekSpan(last, true).short}`, `Report of the week of ${weekSpan(last, false).short}`)}</h3>
            {prepLine && <p className="small">{prepLine}</p>}
            {sends.length === 0 ? (
              <p className="small">{t("Aún no hay envíos registrados de este informe.", "There are no sends on record for this report yet.")}</p>
            ) : (
              <>
                <p className="small">{[
                  t(`${n("SENT")} ${n("SENT") === 1 ? "enviado" : "enviados"}`, `${n("SENT")} sent`),
                  ...(n("SENDING") ? [t(`${n("SENDING")} enviando`, `${n("SENDING")} sending`)] : []),
                  ...(n("UNCERTAIN") ? [t(`${n("UNCERTAIN")} que no se sabe si ${n("UNCERTAIN") === 1 ? "salió" : "salieron"}`, `${n("UNCERTAIN")} unknown whether ${n("UNCERTAIN") === 1 ? "it" : "they"} went out`)] : []),
                  ...(n("FAILED") ? [t(`${n("FAILED")} que no ${n("FAILED") === 1 ? "salió" : "salieron"}`, `${n("FAILED")} that did not go out`)] : []),
                ].join(" · ")}</p>
                <ul className="wm-sends">
                  {sends.map((r) => {
                    const open = (r.state === "UNCERTAIN" || r.state === "FAILED") && r.review !== "LEFT";
                    return (
                      <li key={r.id}>
                        <b>{r.name}</b>
                        <span className={`sig ${SIG[r.state]}`}>{es ? SEND_TEXT[r.state].es : SEND_TEXT[r.state].en}</span>
                        <span className="src">{at(r.at)}{r.attempts > 1 ? t(` · ${r.attempts} intentos`, ` · ${r.attempts} tries`) : ""}</span>
                        {r.state === "UNCERTAIN" && <span className="small wm-why">{t("El servicio de correo no confirmó si salió. SOLU no lo repite solo, para que la persona no lo reciba dos veces.", "The mail service did not confirm whether it went out. SOLU does not repeat it by itself, so the person does not get it twice.")}</span>}
                        {r.state === "FAILED" && <span className="small wm-why">{t(`No salió${r.attempts >= REPORT.tries ? ` después de ${REPORT.tries} intentos` : "; SOLU lo intenta de nuevo en unos minutos"}.`, `It did not go out${r.attempts >= REPORT.tries ? ` after ${REPORT.tries} tries` : "; SOLU tries again in a few minutes"}.`)}</span>}
                        {r.review && <span className="small wm-why">{r.review === "LEFT" ? t(`${r.reviewedByName} decidió dejarlo así.`, `${r.reviewedByName} decided to leave it as it is.`) : t(`${r.reviewedByName} lo envió de nuevo.`, `${r.reviewedByName} sent it again.`)}</span>}
                        {open && (
                          <span className="wm-acts">
                            {!late && <form action={resendTeam.bind(null, r.id)}><button type="submit" className="secondary sm">{t("Volver a enviar", "Send again")}</button></form>}
                            <form action={leaveTeam.bind(null, r.id)}><button type="submit" className="secondary sm">{t("Dejar así", "Leave as it is")}</button></form>
                            {late && <span className="src">{t("Ya pasó la semana de este informe: no se envía tarde.", "The week of this report is over: it is not sent late.")}</span>}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </div>
        </section>
      )}
    </>
  );
}
