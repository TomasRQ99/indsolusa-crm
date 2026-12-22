import { BANDS, BLOCKS, CRITERIA, CRITERION, KINDS, LEVELS, MIN_SCORED, WEIGHTS, bandOf, scoreOf, weakest, type Block, type MeetingScore, type Trend } from "@/lib/meeting-score";

// MI DÍA → Reuniones: the meeting's score (Sandler, Carnegie, efficiency) and how a person's last meetings went.
// The assistant proposes a level per point with its evidence; the numbers come from src/lib/meeting-score.ts.

type T = (es: string, en: string) => string;
const ORDER: Block[] = ["SANDLER", "CARNEGIE", "EFICIENCIA"];
const tone = (n: number) => bandOf(n).tone;

function Bar({ value }: { value: number }) {
  return <div className="bar mt-bar" role="img" aria-label={`${value}/100`}><i className={tone(value)} style={{ width: `${Math.max(2, value)}%` }} /></div>;
}

/** The score of one meeting, with the evidence of every point and what to do next time. */
export function MeetingScoreCard({ s, t, es }: { s: MeetingScore | null; t: T; es: boolean }) {
  const n = scoreOf(s);
  if (!s) return (
    <section className="card" id="calificacion">
      <h2>{t("Calificación de la reunión", "Meeting score")}</h2>
      <p className="small muted">{t("Esta reunión no tiene calificación: el asistente no la calificó (pasa con las reuniones anteriores a esta función, o cuando se habló muy poco).", "This meeting has no score: the assistant did not score it (it happens with meetings before this feature, or when very little was said).")}</p>
    </section>
  );
  const L = (x: { es: string; en: string }) => (es ? x.es : x.en);
  const advice = s.recomendaciones.length ? s.recomendaciones : weakest(s).map((w) => { const c = CRITERION.get(w.clave)!; return { titulo: L(c.label), accion: L(c.tip), frase: "" }; });
  const band = n.total !== null ? bandOf(n.total) : null;
  return (
    <section className="card" id="calificacion">
      <h2>{t("Calificación de la reunión", "Meeting score")} {band && <span className={`sig ${band.tone}`}>{L(band)}</span>}</h2>
      <p className="src">{t(`${L(KINDS[s.tipo])}. Califica la conversación, no a la persona. El asistente propone un nivel de 0 a 3 por punto con las palabras que lo prueban; SOLU suma con reglas fijas.`, `${L(KINDS[s.tipo])}. It scores the conversation, not the person. The assistant proposes a level from 0 to 3 for each point with the words that prove it; SOLU adds up with fixed rules.`)}</p>
      <div className="mt-score">
        <div className="mt-total">
          <b>{n.total ?? "—"}</b><span>/100</span>
          {n.total === null && <span className="src block">{t(`Hacen falta al menos ${MIN_SCORED} puntos con evidencia; hubo ${n.judged}.`, `At least ${MIN_SCORED} points with evidence are needed; there were ${n.judged}.`)}</span>}
        </div>
        <div className="mt-blocks">
          {ORDER.filter((b) => WEIGHTS[s.tipo][b] > 0).map((b) => (
            <div key={b} className="mt-block">
              <div className="row"><b>{L(BLOCKS[b])}</b><span className="grow" /><span>{n.blocks[b] ?? "—"}{n.blocks[b] !== null && <span className="src">/100 · {t(`pesa ${WEIGHTS[s.tipo][b]} %`, `weighs ${WEIGHTS[s.tipo][b]} %`)}</span>}</span></div>
              {n.blocks[b] !== null && <Bar value={n.blocks[b] as number} />}
            </div>
          ))}
          {s.tipo !== "CLIENTE" && <p className="src">{t("Sandler solo se califica en reuniones con un cliente o prospecto.", "Sandler is only scored in meetings with a customer or prospect.")}</p>}
        </div>
      </div>

      {s.fortalezas.length > 0 && (<>
        <h3 className="mt-h">{t("Lo que funcionó", "What worked")}</h3>
        <ul>{s.fortalezas.map((f, k) => <li key={k}>{f}</li>)}</ul>
      </>)}

      {advice.length > 0 && (<>
        <h3 className="mt-h">{t("Recomendaciones para la próxima", "Recommendations for next time")}</h3>
        <ol className="mt-advice">{advice.map((a, k) => <li key={k}><b>{a.titulo}</b>{a.accion && <> {a.accion}</>}{a.frase && <span className="block small">{t("Puedes decir:", "You can say:")} «{a.frase}»</span>}</li>)}</ol>
      </>)}

      <details className="mt-more"><summary><b>{t("Punto por punto", "Point by point")}</b> <span className="src">{t("nivel, lo que se dijo y qué decir la próxima vez", "level, what was said and what to say next time")}</span></summary>
        {ORDER.filter((b) => WEIGHTS[s.tipo][b] > 0).map((b) => {
          const rows = CRITERIA.filter((c) => c.block === b).map((c) => ({ c, x: s.criterios.find((k) => k.clave === c.key) }));
          return (
            <div key={b}>
              <h3 className="mt-h">{L(BLOCKS[b])}</h3>
              <p className="src">{L(BLOCKS[b].about)}</p>
              <div className="tscroll"><table className="mt-t">
                <thead><tr><th>{t("Punto", "Point")}</th><th>{t("Nivel", "Level")}</th><th>{t("Lo que se vio", "What was seen")}</th><th>{t("La próxima vez", "Next time")}</th></tr></thead>
                <tbody>{rows.map(({ c, x }) => (
                  <tr key={c.key}>
                    <td><b>{L(c.label)}</b><span className="src block">{L(c.good)}</span></td>
                    <td>{x && x.nivel !== null ? <span className={`sig ${LEVELS[x.nivel].tone}`}>{x.nivel} · {L(LEVELS[x.nivel])}</span> : <span className="sig wait">{t("No aplica", "Not applicable")}</span>}</td>
                    <td>{x?.evidencia || "—"}{x?.minuto && <span className="src block">{x.minuto}</span>}</td>
                    <td>{x && x.nivel !== null && x.nivel < 3 ? (x.mejor ? `«${x.mejor}»` : L(c.tip)) : "—"}</td>
                  </tr>
                ))}</tbody>
              </table></div>
            </div>
          );
        })}
        <p className="src">{t(`Niveles: 0 Faltó · 1 Débil · 2 A medias · 3 Logrado. Cada bloque = puntos obtenidos sobre los posibles; el total pondera los bloques según el tipo de reunión. Bandas: ${BANDS.map((b) => `${b.es} desde ${b.min}`).join(", ")}.`, `Levels: 0 Missing · 1 Weak · 2 Partly · 3 Achieved. Each block = points earned over points possible; the total weighs the blocks by the kind of meeting. Bands: ${BANDS.map((b) => `${b.en} from ${b.min}`).join(", ")}.`)}</p>
      </details>
    </section>
  );
}

/** How the person's last scored meetings went, and the one or two habits to work on. */
export function TrendCard({ tr, t, es, mine }: { tr: Trend; t: T; es: boolean; mine: boolean }) {
  const L = (x: { es: string; en: string }) => (es ? x.es : x.en);
  if (!tr.count) return null;
  const band = tr.total !== null ? bandOf(tr.total) : null;
  return (
    <section className="card" id="tendencia">
      <h2>{mine ? t("Cómo van mis reuniones", "How my meetings are going") : t("Cómo van las reuniones", "How the meetings are going")} {band && <span className={`sig ${band.tone}`}>{L(band)}</span>}</h2>
      <p className="src">{t(`Promedio de las últimas ${tr.count} reuniones calificadas.`, `Average of the last ${tr.count} scored meetings.`)}{tr.change !== null && (tr.change === 0 ? t(" La última quedó igual al promedio de las anteriores.", " The last one matched the average of the earlier ones.") : tr.change > 0 ? t(` La última quedó ${tr.change} puntos por encima de las anteriores.`, ` The last one was ${tr.change} points above the earlier ones.`) : t(` La última quedó ${-tr.change} puntos por debajo de las anteriores.`, ` The last one was ${-tr.change} points below the earlier ones.`))}</p>
      <div className="mt-score">
        <div className="mt-total"><b>{tr.total ?? "—"}</b><span>/100</span></div>
        <div className="mt-blocks">{ORDER.filter((b) => tr.blocks[b] !== null).map((b) => (
          <div key={b} className="mt-block"><div className="row"><b>{L(BLOCKS[b])}</b><span className="grow" /><span>{tr.blocks[b]}<span className="src">/100</span></span></div><Bar value={tr.blocks[b] as number} /></div>
        ))}</div>
      </div>
      {tr.gaps.length > 0 ? (<>
        <h3 className="mt-h">{t("Lo que se repite y conviene trabajar", "What keeps coming up and is worth working on")}</h3>
        <ol className="mt-advice">{tr.gaps.map((g) => { const c = CRITERION.get(g.key)!; return (
          <li key={g.key}><b>{L(c.label)}</b> <span className="src">{t(`nivel promedio ${g.avg} de 3, en ${g.times} reuniones`, `average level ${g.avg} of 3, in ${g.times} meetings`)}</span><span className="block">{L(c.tip)}</span><span className="block small">{t("Ejercicio:", "Exercise:")} {L(c.drill)}</span></li>
        ); })}</ol>
      </>) : <p className="small">{t("No hay un punto que se repita bajo en dos reuniones o más.", "No point keeps coming out low in two meetings or more.")}</p>}
      {tr.strengths.length > 0 && <p className="small"><b>{t("Lo que ya es un hábito:", "What is already a habit:")}</b> {tr.strengths.map((g) => L(CRITERION.get(g.key)!.label)).join(", ")}.</p>}
    </section>
  );
}

/** The score as a small chip, for lists. */
export function ScoreChip({ score, es }: { score: number | null | undefined; es: boolean }) {
  if (score === null || score === undefined) return null;
  const b = bandOf(score);
  return <span className={`sig ${b.tone}`} title={es ? b.es : b.en}>{score}</span>;
}
