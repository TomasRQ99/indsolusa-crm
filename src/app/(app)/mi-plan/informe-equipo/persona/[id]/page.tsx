import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { dayInput, today } from "@/lib/domain";
import { isWorkingDay } from "@/lib/holidays";
import { makeI18n } from "@/lib/i18n";
import { getWeekMailSettings } from "@/lib/week-mail";
import { WEEK_MAIL_NAME, WEEK_MAIL_PATH, weekSpan } from "@/lib/week-mail-rules";
import { personReportView, recipientsOf } from "@/lib/week-report";
import { followLines, personView } from "@/lib/week-report-mail";
import { REPORT, WEEK_REPORT_NAME, WEEK_REPORT_PATH, personReportPath, reportFacts, talkPoints, type Lang2 } from "@/lib/week-report-rules";
import { prepareConversation } from "../../actions";

// INFORME SEMANAL DE MI EQUIPO · one person's full report of one week. The email carries the summary; this page has
// all of it: every objective, every result, everything at risk and the facts SOLU calculated, each with the name the
// suggestions cite it by.
//
// Who opens it is decided on the server from the signed-in person: the person themselves (what is written about
// someone is visible to them, decision E-03), whoever leads them on record, and Gerencia. Anyone else gets «not
// found», whatever the address says. The person reads the same facts, suggestions and questions their leader
// receives; only «Seguimiento» and «Preparar conversación» belong to whoever leads.

const CHIP = { ok: "ok", attn: "attn", risk: "risk", plain: "dash" } as const;

export default async function InformePersonaPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ w?: string; err?: string }> }) {
  const [{ id }, sp, user] = await Promise.all([params, searchParams, requireUser()]);
  const v = await personReportView(user, id, sp.w ?? null);
  if (!v) notFound();
  const i = makeI18n(user.lang);
  const { t, es } = i;
  const lang: Lang2 = es ? "ES" : "EN";
  const self = v.as === "self";
  const [readers, settings] = await Promise.all([self ? recipientsOf(id) : Promise.resolve([]), getWeekMailSettings()]);
  const span = weekSpan(v.week, es);
  const at = (d: Date) => new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Bogota" }).format(d);
  const name = es ? WEEK_REPORT_NAME.es : WEEK_REPORT_NAME.en;
  const r = v.report;
  const p = r ? personView(r, lang) : null;
  const facts = r ? reportFacts(r.input) : [];
  const points = r && !self ? talkPoints(r, lang) : [];
  const T = today();
  // The date proposed for the conversation: the next working day.
  let when = new Date(T.getTime() + 864e5);
  while (!isWorkingDay(when)) when = new Date(when.getTime() + 864e5);
  const list = (xs: string[]) => new Intl.ListFormat(es ? "es" : "en", { style: "long", type: "conjunction" }).format(xs);
  const errMsg: Record<string, string> = {
    fecha: t("Elige una fecha de hoy en adelante, dentro de los próximos 90 días. No se creó nada.", "Choose a date from today on, within the next 90 days. Nothing was created."),
    puntos: t("Marca al menos un punto para la conversación. No se creó nada.", "Tick at least one point for the conversation. Nothing was created."),
  };
  const weekLink = (w: string) => personReportPath(id, w);

  return (
    <>
      <div className="ph">
        <div>
          <div className="crumb">
            <Link href="/mi-plan">{t("Mi semana", "My week")}</Link> · {self ? <Link href={WEEK_MAIL_PATH}>{es ? WEEK_MAIL_NAME.es : WEEK_MAIL_NAME.en}</Link> : <Link href={`${WEEK_REPORT_PATH}?w=${v.week}#vista`}>{name}</Link>}
          </div>
          <h1>{self ? t("Lo que recibe tu líder sobre tu semana", "What your leader receives about your week") : t(`Informe semanal de ${p?.name ?? ""}`.trim(), `Weekly report on ${p?.name ?? ""}`.trim())}</h1>
          <p>
            {t(`Semana ${span.long}.`, `Week of ${span.long}.`)}{" "}
            {self
              ? t("Esto es exactamente lo que se recibe sobre ti: los mismos hechos, las mismas sugerencias y las mismas preguntas.", "This is exactly what is received about you: the same facts, the same suggestions and the same questions.")
              : p ? [p.role, p.newcomer].filter(Boolean).join(" · ") : ""}
          </p>
        </div>
      </div>
      {sp.err && errMsg[sp.err] && <div className="note risk" role="alert">{errMsg[sp.err]}</div>}

      {self && (
        <section className="card" id="quien">
          <div className="bhead"><h2>{t("Quién lo recibe", "Who receives it")}</h2></div>
          <p className="wr-line">
            {!settings.value.team
              ? t(`«${name}» está apagado: hoy nadie recibe un informe sobre ti. Así se leería si Gerencia lo enciende.`, `“${name}” is off: nobody receives a report about you today. This is how it would read if Management turns it on.`)
              : readers.length
                ? t(`Lo ${readers.length === 1 ? "recibe" : "reciben"} ${list(readers.map((x) => x.name))}, el primer día hábil de cada semana.`, `It is received by ${list(readers.map((x) => x.name))}, on the first working day of each week.`)
                : t("Nadie recibe un informe sobre ti.", "Nobody receives a report about you.")}
          </p>
          <p className="small">{t("Incluye tus objetivos y cómo quedaron, el tiempo comprometido y real de tu sesión del lunes, tus resultados frente a tu propio promedio y tu meta, lo que está en riesgo, cómo planeaste tu tiempo por familia y lo que las reglas de SOLU te señalaron en tu cierre.", "It includes your objectives and how they ended, the committed and real time of your Monday session, your results against your own average and goal, what is at risk, how you planned your time by family and what SOLU's rules pointed out in your closing.")} <b>{t("Nunca incluye tu agenda, tus bloques, sus títulos o notas, ni lo que escribes en «¿Qué pasó?» o al cerrar tu día y tu semana.", "It never includes your agenda, your blocks, their titles or notes, or what you write under “What happened?” or when closing your day and your week.")}</b> {t("No tiene puntajes ni te compara con otras personas.", "It has no scores and does not compare you with other people.")}</p>
        </section>
      )}

      <section className="card" id="informe">
        <div className="bhead"><h2>{t("Hechos", "Facts")}</h2></div>
        {v.weeks.length > 1 && (
          <p className="wr-weeks">
            <b>{t("Semanas:", "Weeks:")}</b>
            {v.weeks.map((w) => w === v.week ? <span key={w} aria-current="true"><b>{weekSpan(w, es).short}</b></span> : <Link key={w} href={weekLink(w)}>{weekSpan(w, es).short}</Link>)}
          </p>
        )}
        {!r || !p ? (
          <p className="note">{t("No hay un informe guardado de esa semana.", "There is no report kept for that week.")}</p>
        ) : (
          <>
            <p className="note">{v.frozenAt
              ? t(`Este informe salió el ${at(v.frozenAt)}. Desde entonces sus cifras están fijas: lo que cambió después no aparece aquí.`, `This report went out on ${at(v.frozenAt)}. Since then its figures are fixed: what changed afterwards does not show here.`)
              : v.kept
                ? t(`Cifras tomadas el ${v.at ? at(v.at) : ""}. Todavía no se ha enviado.`, `Figures taken on ${v.at ? at(v.at) : ""}. It has not been sent yet.`)
                : t("Vista previa: las cifras son las de este momento y nada queda guardado. La IA escribe sus sugerencias cuando el informe se prepara.", "Preview: the figures are the ones of this moment and nothing is kept. The AI writes its suggestions when the report is prepared.")}</p>
            {p.chips.length > 0 && <p className="wr-chips">{p.chips.map((c, k) => <span key={k} className={`sig ${CHIP[c.kind]}`}>{c.text}</span>)}</p>}
            {p.away ? <p className="wr-line">{p.away}</p> : (
              <>
                {p.awayNote && <p className="small">{p.awayNote}</p>}

                <h3 className="wr-h">{t("Objetivos de la semana", "Objectives of the week")}</h3>
                <p className="wr-line">{p.goalsLine}</p>
                {p.goals.length > 0 && (
                  <ul className="wr-list">
                    {p.goals.map((g, k) => (
                      <li key={k}>
                        <span><b>{g.text}</b>{g.carried ? <span className="src"> · {t("viene de una semana anterior", "continues from an earlier week")}</span> : null}</span>
                        <span className={`sig ${CHIP[g.chip]}`}>{g.state}</span>
                        <span className="src">{g.progress}</span>
                      </li>
                    ))}
                  </ul>
                )}

                <h3 className="wr-h">{t("Sesión del lunes", "Monday session")}</h3>
                <p className="wr-line">{p.sessionLine}</p>

                <h3 className="wr-h">{t("Resultados", "Results")}</h3>
                {!p.results ? <p className="small">{t("Sin resultados registrados esta semana.", "No results on record this week.")}</p> : (
                  <>
                    <p className="small">{p.results.note}</p>
                    <div style={{ overflowX: "auto" }}>
                      <table className="wr-t">
                        <thead>
                          <tr>
                            <th scope="col">{t("Resultado", "Result")}</th>
                            <th scope="col">{t("Esta semana", "This week")}</th>
                            {p.results.hasAvg && <th scope="col">{t("Su promedio", "Their average")}</th>}
                            {p.results.month && <th scope="col">{t(`Meta de ${p.results.month}`, `Goal for ${p.results.month}`)}</th>}
                          </tr>
                        </thead>
                        <tbody>
                          {p.results.rows.map((x) => (
                            <tr key={x.key}>
                              <th scope="row">{x.name}</th>
                              <td>{x.week}{x.toneWord && <><br /><span className={x.tone === "up" ? "wr-up" : "wr-down"}>{x.tone === "up" ? "▲" : "▼"} {x.toneWord}</span></>}</td>
                              {p.results!.hasAvg && <td>{x.avg ?? "—"}</td>}
                              {p.results!.month && <td>{x.target ?? "—"}{x.soFar && <><br /><span className="src">{x.soFar}</span></>}</td>}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}

                {p.trend.lines.length > 0 && (
                  <>
                    <h3 className="wr-h">{t(`Últimas ${p.trend.weeks} semanas`, `Last ${p.trend.weeks} weeks`)}</h3>
                    <p className="small">{t("De la más antigua a la más reciente; la última es la semana de este informe.", "Oldest to latest; the last one is the week of this report.")}</p>
                    <ul className="wr-list">
                      {p.trend.lines.map((x) => <li key={x.key}><span><b>{x.name}</b></span><span>{x.values}</span></li>)}
                    </ul>
                  </>
                )}

                <h3 className="wr-h">{t("En riesgo", "At risk")}</h3>
                {p.risk.items.length === 0 ? <p className="small">{p.risk.none}</p> : (
                  <ul className="wr-list">
                    {p.risk.items.map((x, k) => (
                      <li key={k}>
                        <span className={`sig ${x.tone === "risk" ? "risk" : "attn"}`}>{x.word}</span>
                        <span>{x.lead && <b>{x.lead}. </b>}{x.href ? <Link href={x.href}>{x.text}</Link> : x.text}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="src"><Link href={`/mi-dia/panorama?de=${id}`}>{self ? t("Abrir Mi panorama", "Open My outlook") : t(`Abrir el panorama de ${p.first}`, `Open ${p.first}'s outlook`)}</Link></p>

                {p.planned && (
                  <>
                    <h3 className="wr-h">{t("Tiempo planeado por familia", "Planned time by family")}</h3>
                    <ul className="wr-list">
                      {p.planned.rows.map((x) => <li key={x.name}><span><b>{x.name}</b></span><span>{x.time} · {x.share}</span></li>)}
                      <li><span><b>{t("Total planeado", "Total planned")}</b></span><span>{p.planned.total}</span></li>
                    </ul>
                  </>
                )}
              </>
            )}
          </>
        )}
      </section>

      {r && p && !p.away && (
        <>
          <section className="card" id="reconocer">
            <div className="bhead"><h2>{t("Fortaleza para reconocer", "Strength to recognise")}</h2></div>
            <p className="wr-line">{p.strength ?? p.noStrength}</p>
          </section>

          <section className="card" id="sugerencias">
            <div className="bhead"><h2>{t("Sugerencias", "Suggestions")}</h2></div>
            {p.suggestions.note && <p className="small">{p.suggestions.note}</p>}
            {p.suggestions.ai.map((s, k) => (
              <div key={k} className="wr-rec">
                <span className="sig ai">{s.title}</span>
                <dl>
                  <dt>{t("Lo que muestran los datos", "What the data shows")}</dt><dd>{s.shows}</dd>
                  <dt>{t("Posible causa (hipótesis)", "Possible cause (hypothesis)")}</dt><dd>{s.cause}</dd>
                  <dt>{t("Acción concreta", "Concrete action")}</dt><dd>{s.action}</dd>
                  <dt>{t(`Cómo saber si funcionó (2 a 4 semanas)`, `How to tell whether it worked (2 to 4 weeks)`)}</dt><dd>{s.check}</dd>
                  <dt>{t("Hechos que usa", "Facts it uses")}</dt><dd className="src">{s.cites}</dd>
                </dl>
              </div>
            ))}
            {p.suggestions.rules.length > 0 && (
              <ul className="wr-list">
                {p.suggestions.rules.map((s, k) => (
                  <li key={k}>
                    <span className="sig wait">{t("Regla fija de SOLU", "SOLU's fixed rule")}</span>
                    <span>{self ? t("SOLU te señaló en tu cierre:", "SOLU pointed out in your closing:") : t("SOLU le señaló en su cierre:", "SOLU pointed out in their closing:")} «{s.said}» <span className="src">{s.ask}</span></span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card" id="conversar">
            <div className="bhead"><h2>{t("Para conversar", "To discuss")}</h2></div>
            {p.questions.length === 0 ? <p className="small">{t("Sin preguntas esta semana.", "No questions this week.")}</p> : (
              <>
                <ol className="wr-q">
                  {p.questions.map((q, k) => <li key={k}>{q.text}{q.ai && !p.questions.every((x) => x.ai) ? <> <span className="sig ai">{t("IA", "AI")}</span></> : null}</li>)}
                </ol>
                <p className="src">{p.questionsNote}</p>
              </>
            )}
          </section>
        </>
      )}

      {!self && v.follow && (
        <section className="card" id="seguimiento">
          <div className="bhead"><h2>{t("Seguimiento", "Follow-up")}</h2></div>
          <ul className="wr-list">
            {followLines(v.follow, dayInput(T), es).map((x, k) => <li key={k}><span>{x}</span></li>)}
          </ul>
          <p className="src">{t("Solo conversaciones entre tú y esta persona, de EQUIPO → Conversaciones de desarrollo. La IA no las recibe.", "Only conversations between you and this person, from TEAM → Development conversations. The AI does not receive them.")}{v.follow.next ? <> <Link href={`/equipo/reuniones/${v.follow.next.id}`}>{t("Abrir la próxima conversación", "Open the next conversation")}</Link></> : null}</p>
        </section>
      )}

      {!self && r && points.length > 0 && (
        <section className="card" id="conversacion">
          <div className="bhead"><h2>{t("Preparar conversación", "Prepare conversation")}</h2></div>
          <p className="small">{t(`Crea una conversación 1:1 con ${p?.first ?? ""} en EQUIPO, con los puntos que marques como agenda. Los dos la ven, con sus puntos. No se crea nada hasta que la confirmes abajo.`, `It creates a 1:1 conversation with ${p?.first ?? ""} in TEAM, with the points you tick as its agenda. Both of you see it, with its points. Nothing is created until you confirm below.`)}</p>
          {v.follow?.next && <p className="note">{t(`Ya tienen una conversación programada para el ${i.date(new Date(`${v.follow.next.on}T00:00:00Z`))}.`, `You already have a conversation scheduled for ${i.date(new Date(`${v.follow.next.on}T00:00:00Z`))}.`)} <Link href={`/equipo/reuniones/${v.follow.next.id}`}>{t("Abrirla", "Open it")}</Link></p>}
          <form action={prepareConversation.bind(null, id, v.week)} className="wr-talk">
            <label className="wr-when">{t("Fecha de la conversación", "Date of the conversation")} *
              <input type="date" name="on" required defaultValue={dayInput(when)} min={dayInput(T)} />
            </label>
            <fieldset className="wr-pts">
              <legend>{t("Puntos para la agenda", "Points for the agenda")}</legend>
              {points.map((x) => (
                <label key={x.key} className="wr-pt">
                  <input type="checkbox" name="p" value={x.key} defaultChecked />
                  <span><span className={`sig ${["Sugerencia de IA", "AI suggestion"].includes(x.label) ? "ai" : "wait"}`}>{x.label}</span> {x.text}</span>
                </label>
              ))}
            </fieldset>
            <div><button type="submit">{t("Crear la conversación 1:1", "Create the 1:1 conversation")}</button></div>
          </form>
        </section>
      )}

      {r && facts.length > 0 && (
        <section className="card" id="hechos">
          <details className="wr-more">
            <summary><b>{t("Lo que SOLU calculó", "What SOLU calculated")}</b> <span className="src">{t(`${facts.length} hechos · es la lista completa que recibe la IA`, `${facts.length} facts · the complete list the AI receives`)}</span></summary>
            <p className="small">{t(`SOLU calcula cada cifra. La IA recibe solo estos hechos, con la persona como «[PERSONA]»: sin nombre, sin cargo, sin fechas, sin clientes, sin el texto de los objetivos y sin ausencias. Solo se le consulta cuando la persona tiene al menos ${REPORT.minWeeks} semanas de registros propios.`, `SOLU calculates every figure. The AI receives only these facts, with the person as “[PERSONA]”: no name, no role, no dates, no customers, no objective text and no absences. It is asked only when the person has at least ${REPORT.minWeeks} weeks of their own records.`)}</p>
            <ul className="wr-facts">
              {facts.map((f) => <li key={f.id}><b>{es ? f.label.es : f.label.en}.</b> {es ? f.text.es : f.text.en}</li>)}
            </ul>
          </details>
        </section>
      )}
    </>
  );
}
