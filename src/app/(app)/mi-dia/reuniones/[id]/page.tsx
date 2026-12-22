import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { makeI18n } from "@/lib/i18n";
import { db } from "@/lib/db";
import { MEETING_STATUS, PAIN_STRENGTH, SIDE, assistantName, cleanClientDoc, cleanHtml, cleanResult, clientDocLeak, isOpenStatus, mayChangeMeeting, mayOpenMeeting, mayReadFeedback, minutesLabel, shownStatus, whenLabel } from "@/lib/meeting-rules";
import { agentState, supplierNames } from "@/lib/meetings";
import { cancelMeeting, linkAccount } from "../actions";
import { MeetingScoreCard } from "../Score";
import { CopyText, Live } from "../Live";

// One meeting: where the assistant stands while it is open, and afterwards everything it wrote. Two halves, kept
// apart on purpose: what is for the customer (document + follow-up text, with nothing internal) and what is only for
// us (pains, commitments, internal report, what was on screen, personal feedback, transcript).

const plain = (html: string) => html.replace(/<\/(p|li|h1|h2|h3|tr|div)>/g, "\n").replace(/<br>/g, "\n").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();

export default async function MeetingPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const user = await requireUser();
  const i = makeI18n(user.lang);
  const { t } = i;
  const { id } = await params;
  const sp = await searchParams;
  const m = await db.meeting.findUnique({ where: { id }, include: { owner: { select: { name: true } }, account: { select: { id: true, name: true } }, deal: { select: { id: true, code: true, title: true } }, files: { where: { kind: "SCREEN" }, orderBy: { n: "asc" }, select: { n: true, meta: true } } } });
  if (!m || !mayOpenMeeting(user, m)) notFound();
  const now = new Date();
  const shown = shownStatus(m, now);
  const open = isOpenStatus(shown);
  const st = MEETING_STATUS[shown];
  const mine = m.ownerId === user.id;
  const mayChange = mayChangeMeeting(user, m);
  const r = cleanResult(m.result);
  const doc = cleanClientDoc(m.clientDoc) ?? r.cliente;
  const reviewed = !!cleanClientDoc(m.clientDoc);
  const [agent, leak] = await Promise.all([open ? agentState(now) : null, doc ? supplierNames().then((n) => clientDocLeak(doc, n)) : null]);
  const summary = cleanHtml(m.summaryHtml), report = cleanHtml(m.reportHtml), feedback = mayReadFeedback(user, m) ? cleanHtml(m.feedbackHtml) : "";
  const mailText = r.correo ? [r.correo.antes, plain(summary), r.correo.despues].filter(Boolean).join("\n\n") : "";
  const titleOf = new Map(r.pantallas.map((p) => [p.n, p]));
  const next: Record<string, string> = {
    WAITING: now < m.startsAt ? t(`El asistente entrará a la reunión el ${whenLabel(m.startsAt, i.es)} (hora de Colombia). No tienes que hacer nada más.`, `The assistant will join the meeting on ${whenLabel(m.startsAt, i.es)} (Colombia time). There is nothing else for you to do.`) : t("El asistente la recogerá en el próximo minuto y entrará.", "The assistant will pick it up within the next minute and join."),
    CLAIMED: t("El asistente ya tiene la reunión y está entrando.", "The assistant has the meeting and is joining."),
    LOBBY: t("El asistente está en la sala de espera. Alguien de la reunión debe admitirlo: búscalo en «Personas» con su nombre y pulsa «Admitir».", "The assistant is in the waiting room. Somebody in the meeting must admit it: find it under “People” by its name and press “Admit”."),
    WRITING: t("El asistente está dentro y toma notas. Cuando la reunión termine, escribe el informe (tarda unos minutos).", "The assistant is inside and taking notes. When the meeting ends, it writes the report (it takes a few minutes)."),
    WRITING_UP: t("La reunión terminó. El asistente está escribiendo el resumen, el informe y el documento para el cliente. Suele tardar de 3 a 8 minutos.", "The meeting ended. The assistant is writing the summary, the report and the document for the customer. It usually takes 3 to 8 minutes."),
  };
  const okMsg: Record<string, string> = {
    cancelada: t("Cancelada. Si el asistente estaba dentro, sale en el próximo minuto.", "Cancelled. If the assistant was inside, it leaves within the next minute."),
    ya: t("Ya habías pedido al asistente para esta reunión: es esta.", "You had already asked the assistant for this meeting: this is it."),
    documento: t("Documento para el cliente guardado como revisado.", "Customer document saved as reviewed."),
    cliente: t("Listo: la reunión quedó anotada en el historial del cliente, con el resumen, los dolores y los compromisos.", "Done: the meeting was recorded in the customer's history, with the summary, the pains and the commitments."),
  };
  const errMsg: Record<string, string> = { cerrada: t("Esta reunión ya no se puede cambiar.", "This meeting can no longer be changed."), cliente: t("Elige un cliente de la lista. No se guardó nada.", "Choose a customer from the list. Nothing was saved.") };
  const accounts = shown === "DONE" && !m.account && mayChange ? await db.account.findMany({ where: { internal: false }, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 800 }) : [];

  return (
    <>
      {open && <Live />}
      <div className="ph"><div>
        <p className="src"><Link href="/mi-dia/reuniones">← {t("Reuniones", "Meetings")}</Link></p>
        <h1>{m.topic || m.title}</h1>
        <p><span className={`sig ${st.tone}`}>{t(st.es, st.en)}</span> · {whenLabel(m.joinedAt ?? m.startsAt, i.es)}{minutesLabel(m.joinedAt, m.endedAt, i.es) ? ` · ${minutesLabel(m.joinedAt, m.endedAt, i.es)}` : ""}
          {m.account && <> · <Link href={`/accounts/${m.account.id}`}>{m.account.name}</Link></>}
          {m.deal && <> · <Link href={`/deals/${m.deal.id}`}>{m.deal.code ?? m.deal.title}</Link></>}
          {!mine && <> · {t("de", "by")} {m.owner.name}</>}</p>
      </div></div>
      {sp.ok && okMsg[sp.ok] && <div className="note okn">{okMsg[sp.ok]}</div>}
      {sp.err && errMsg[sp.err] && <div className="note risk">{errMsg[sp.err]}</div>}

      {open && (
        <section className="card" id="estado">
          <h2>{t("En qué va", "Where it stands")}</h2>
          <p>{next[shown]}</p>
          {m.statusNote && <p className="src">{m.statusNote}</p>}
          {agent && !agent.connected && <div className="note risk"><span><b>{t("El asistente está apagado.", "The assistant is off.")}</b> {t("No entrará hasta que su computador esté encendido y con sesión abierta.", "It will not join until its computer is on and signed in.")}</span></div>}
          <p className="src">{t(`Entra con el nombre «${assistantName(m.owner.name, m.lang)}». Recuerda avisar al empezar: «Los acompaña un asistente que toma notas de la reunión${m.screens ? " y guarda lo que se comparte en pantalla" : ""}. ¿Están de acuerdo?».`, `It joins under the name “${assistantName(m.owner.name, m.lang)}”. Remember to say at the start: “A note-taking assistant is with us${m.screens ? "; it also keeps what is shared on screen" : ""}. Is that all right?”.`)}</p>
          {mayChange && <form action={cancelMeeting.bind(null, m.id)} data-confirm={t("¿Cancelar? Si el asistente está dentro, sale de la reunión y no se escribe ningún informe.", "Cancel? If the assistant is inside, it leaves the meeting and no report is written.")}><button type="submit" className="secondary">{shown === "WRITING" || shown === "LOBBY" ? t("Sacar al asistente de la reunión", "Take the assistant out of the meeting") : t("Cancelar", "Cancel")}</button></form>}
        </section>
      )}

      {!open && shown !== "DONE" && (
        <section className="card">
          <h2>{t(st.es, st.en)}</h2>
          <p>{shown === "MISSED" ? t("El asistente no alcanzó a entrar: su computador estaba apagado o la reunión no abrió. No quedó nada escrito.", "The assistant did not get in: its computer was off or the meeting did not open. Nothing was written.") : shown === "CANCELLED" ? t("Se canceló antes de terminar. No quedó nada escrito.", "It was cancelled before it ended. Nothing was written.") : t("El asistente no pudo terminar esta reunión.", "The assistant could not finish this meeting.")}</p>
          {m.statusNote && <p className="src">{m.statusNote}</p>}
          <p><Link className="btn secondary sm" href="/mi-dia/reuniones#nueva">{t("Pedir al asistente para otra reunión", "Ask the assistant for another meeting")} →</Link></p>
        </section>
      )}

      {shown === "DONE" && (
        <>
          {r.verificar.length > 0 && (
            <section className="card mt-verify" id="verificar">
              <h2>{t("Revisa esto antes de compartir nada", "Check this before sharing anything")} <span className="sig attn">{r.verificar.length}</span></h2>
              <ul>{r.verificar.map((v, k) => <li key={k}>{v}</li>)}</ul>
              <p className="src">{t("El asistente escribe a partir de los subtítulos de Teams: puede oír mal un nombre, una cifra o una fecha.", "The assistant writes from Teams captions: it can mishear a name, a figure or a date.")}</p>
            </section>
          )}

          <section className="card" id="cliente">
            <div className="mt-head"><b>{t("PARA EL CLIENTE", "FOR THE CUSTOMER")}</b><span className="grow" /><span className="src">{t("Nada sale solo: tú lo revisas y tú lo envías.", "Nothing goes out by itself: you review it and you send it.")}</span></div>
            <h3 className="mt-h">{t("Documento para el cliente", "Document for the customer")} {doc && (reviewed ? <span className="sig ok">{t("Revisado", "Reviewed")}</span> : <span className="sig attn">{t("Borrador del asistente", "Assistant's draft")}</span>)}</h3>
            {!doc ? <p className="small muted">{t("El asistente no preparó documento para esta reunión (pasa cuando no hubo cliente o se habló muy poco).", "The assistant prepared no document for this meeting (it happens when there was no customer or very little was said).")}</p> : (
              <>
                <p className="small">{t("Unas pocas páginas con lo que entendimos de su operación, lo que hoy les cuesta, cómo podemos ayudar y los próximos pasos. Sin precios y sin nada interno.", "A few pages with what we understood about their operation, what it costs them today, how we can help and the next steps. No prices and nothing internal.")}</p>
                {leak && <div className="note risk"><span>{t(`El documento contiene «${leak}», que es interno o es el nombre de un proveedor nuestro. No se puede abrir hasta que lo corrijas.`, `The document contains “${leak}”, which is internal or the name of one of our suppliers. It cannot be opened until you correct it.`)}</span></div>}
                <div className="row">
                  {!leak && <a className="btn" href={`/documentos/reunion/${m.id}`} target="_blank" rel="noopener">{t("Abrir el documento", "Open the document")} →</a>}
                  {mayChange && <Link className="btn secondary" href={`/mi-dia/reuniones/${m.id}/documento`}>{reviewed ? t("Corregir el documento", "Correct the document") : t("Revisar y corregir", "Review and correct")}</Link>}
                </div>
                <p className="src">{t("Para enviarlo: ábrelo, pulsa «Imprimir / guardar PDF», elige «Guardar como PDF» y adjunta ese archivo a tu correo.", "To send it: open it, press “Print / save PDF”, choose “Save as PDF” and attach that file to your email.")}</p>
              </>
            )}
            {r.correo && (
              <>
                <h3 className="mt-h">{t("Texto para el correo de seguimiento", "Text for the follow-up email")}</h3>
                <p className="small"><b>{t("Asunto", "Subject")}:</b> {r.correo.asunto}{r.correo.para.length > 0 && <> · <b>{t("Para", "To")}:</b> {r.correo.para.join(", ")}</>}{r.correo.cc.length > 0 && <> · <b>CC:</b> {r.correo.cc.join(", ")}</>}</p>
                <pre className="mt-mail">{mailText}</pre>
                <div className="row"><CopyText text={mailText} label={t("Copiar el texto", "Copy the text")} done={t("Copiado", "Copied")} /><CopyText text={r.correo.asunto} label={t("Copiar el asunto", "Copy the subject")} done={t("Copiado", "Copied")} /></div>
                <p className="src">{t("Pégalo en un correo tuyo y léelo antes de enviarlo. Los correos son solo los que escribiste al agendar.", "Paste it into an email of yours and read it before sending. The addresses are only the ones you typed when scheduling.")}</p>
              </>
            )}
          </section>

          <section className="card" id="resumen">
            <h2>{t("Resumen para compartir", "Summary to share")}</h2>
            {summary ? <div className="mt-doc" dangerouslySetInnerHTML={{ __html: summary }} /> : <p className="small muted">{t("Sin resumen.", "No summary.")}</p>}
          </section>

          <MeetingScoreCard s={r.calificacion} t={t} es={i.es} />

          <section className="card" id="dolores">
            <div className="mt-head"><b>{t("SOLO PARA NOSOTROS", "FOR US ONLY")}</b><span className="grow" /><span className="src">{t("Nunca se adjunta ni se envía a un cliente.", "Never attached or sent to a customer.")}</span></div>
            <h3 className="mt-h">{t("Dolores detectados", "Pains detected")}</h3>
            {r.dolores.length === 0 ? <p className="small muted">{t("El asistente no encontró dolores dichos por el cliente.", "The assistant found no pains voiced by the customer.")}</p> : (
              <div className="tscroll"><table className="mt-t">
                <thead><tr><th>{t("Dolor", "Pain")}</th><th>{t("Fuerza", "Strength")}</th><th>{t("Lo que dijeron", "What they said")}</th><th>{t("Lo que les cuesta", "What it costs them")}</th><th>{t("Pregunta para la próxima vez", "Question for next time")}</th></tr></thead>
                <tbody>{r.dolores.map((p, k) => (
                  <tr key={k}><td><b>{p.nombre}</b></td><td><span className={`sig ${PAIN_STRENGTH[p.fuerza].tone}`}>{t(PAIN_STRENGTH[p.fuerza].es, PAIN_STRENGTH[p.fuerza].en)}</span></td>
                    <td>{p.cita ? `«${p.cita}»` : "—"}{(p.quien || p.minuto) && <span className="src block">{[p.quien, p.minuto].filter(Boolean).join(" · ")}</span>}</td><td>{p.costo || "—"}</td><td>{p.pregunta || "—"}</td></tr>
                ))}</tbody>
              </table></div>
            )}
            <h3 className="mt-h">{t("Compromisos", "Commitments")}</h3>
            {r.compromisos.length === 0 ? <p className="small muted">{t("No quedó ningún compromiso dicho en la reunión.", "No commitment was voiced in the meeting.")}</p> : (
              <div className="tscroll"><table className="mt-t">
                <thead><tr><th>{t("Qué", "What")}</th><th>{t("Quién", "Who")}</th><th>{t("Para cuándo", "By when")}</th></tr></thead>
                <tbody>{r.compromisos.map((c, k) => <tr key={k}><td>{c.accion}</td><td>{c.responsable || "—"} <span className={`sig ${c.lado === "NOSOTROS" ? "info" : "wait"}`}>{t(SIDE[c.lado].es, SIDE[c.lado].en)}</span></td><td>{c.fecha || t("Sin fecha", "No date")}</td></tr>)}</tbody>
              </table></div>
            )}
            {m.account && <p className="src">{t("La reunión quedó anotada en el historial del cliente, con el resumen, los dolores y los compromisos (sin la calificación ni el feedback).", "The meeting was recorded in the customer's history, with the summary, the pains and the commitments (without the score or the feedback).")} <Link href={`/accounts/${m.account.id}#reuniones`}>{t("Abrir el cliente", "Open the customer")} →</Link></p>}
            {!m.account && mayChange && (
              <form action={linkAccount.bind(null, m.id)} className="row mt-link" id="cliente-anotar">
                <label>{t("¿Fue con un cliente? Anótala en su historial", "Was it with a customer? Record it in their history")}<select name="accountId" defaultValue="" required><option value="">{t("Elige el cliente", "Choose the customer")}</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
                <button type="submit" className="secondary">{t("Anotar en el cliente", "Record on the customer")}</button>
              </form>
            )}
          </section>

          {m.files.length > 0 && (
            <section className="card" id="pantallas">
              <h2>{t("Lo que se mostró en pantalla", "What was shown on screen")} <span className="sig wait">{m.files.length}</span></h2>
              <div className="mt-shots">{m.files.map((f) => { const p = titleOf.get(f.n); const meta = (f.meta ?? {}) as { hora?: string; quien?: string }; return (
                <figure key={f.n}>
                  <a href={`/mi-dia/reuniones/${m.id}/pantalla/${f.n}`} target="_blank" rel="noopener"><img src={`/mi-dia/reuniones/${m.id}/pantalla/${f.n}`} alt={p?.titulo || t(`Pantalla ${f.n}`, `Screen ${f.n}`)} loading="lazy" /></a>
                  <figcaption><b>{f.n}. {p?.titulo || t("Pantalla compartida", "Shared screen")}</b><span className="src block">{[p?.hora || meta.hora, p?.quien || meta.quien].filter(Boolean).join(" · ")}</span>{p?.descripcion && <span className="small block">{p.descripcion}</span>}</figcaption>
                </figure>
              ); })}</div>
            </section>
          )}

          <section className="card" id="informe">
            <details className="mt-more"><summary><b>{t("Informe interno completo", "Full internal report")}</b> <span className="src">{t("todo lo conversado, decisiones, tareas, puntos a considerar, evaluación", "everything discussed, decisions, tasks, points to consider, evaluation")}</span></summary>
              {report ? <div className="mt-doc" dangerouslySetInnerHTML={{ __html: report }} /> : <p className="small muted">{t("Sin informe.", "No report.")}</p>}
            </details>
          </section>

          {mine ? (
            <section className="card" id="feedback">
              <details className="mt-more"><summary><b>{t("Tu feedback personal", "Your personal feedback")}</b> <span className="src">{t("solo lo ves tú: cómo hablaste y cómo conversaste", "only you see it: how you spoke and how you discussed")}</span></summary>
                {feedback ? <div className="mt-doc" dangerouslySetInnerHTML={{ __html: feedback }} /> : <p className="small muted">{t("Sin feedback para esta reunión.", "No feedback for this meeting.")}</p>}
              </details>
            </section>
          ) : <p className="src">{t(`El feedback personal de esta reunión solo lo ve ${m.owner.name}.`, `Only ${m.owner.name} sees the personal feedback of this meeting.`)}</p>}

          <section className="card" id="transcripcion">
            <details className="mt-more"><summary><b>{t("Transcripción", "Transcript")}</b> <span className="src">{m.words ? t(`${i.n(m.words)} palabras · quién dijo qué`, `${i.n(m.words)} words · who said what`) : t("quién dijo qué", "who said what")}</span></summary>
              {m.transcript ? <pre className="mt-tr">{m.transcript}</pre> : <p className="small muted">{t("Sin transcripción.", "No transcript.")}</p>}
            </details>
          </section>
        </>
      )}
    </>
  );
}
