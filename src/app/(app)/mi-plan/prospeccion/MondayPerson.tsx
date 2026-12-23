import { ROLE_LABEL } from "@/lib/permissions";
import type { TeamPerson, TeamWeek } from "@/lib/monday-team";
import { GOAL, isGoalKind, RESULT, reviewProgressText, teamClosed, teamCommitted, teamGoals, teamReal, teamSession, UNCONFIRMED } from "@/lib/monday-rules";
import { dayOf } from "@/lib/week-rules";

// LUNES DE PROSPECCIÓN, delivery 3. One person's row as their leader, Dirección Comercial and Gerencia read it: the
// time they committed, the real time of their Monday session, whether it was held, their objectives and how they
// ended, and their own earlier weeks. The SAME piece draws the leader's list and the person's «Lo que ven de ti»,
// so a person always reads exactly what is seen of them. Facts in neutral words; nothing here is red.
export function MondayPerson({ p, es, own }: { p: TeamPerson; es: boolean; /** the person reading their own row */ own?: boolean }) {
  const t = (a: string, b: string) => (es ? a : b);
  const dm = new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { day: "numeric", month: "short", timeZone: "UTC" });
  const closedOn = new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { weekday: "short", day: "numeric", month: "short", timeZone: "America/Bogota" });
  const wk = (w: string) => dm.format(dayOf(w));
  const W = p.week;
  const closed = (c: TeamWeek) => `${teamClosed(c, es)}${c.closedAt ? t(` el ${closedOn.format(new Date(c.closedAt))}`, ` on ${closedOn.format(new Date(c.closedAt))}`) : ""}`;
  const com = teamCommitted(W, es);
  const n = p.goals.length, h = p.history.length;

  return (
    <li className="lt-p" data-person={own ? "me" : p.id}>
      <div className="lt-top">
        <b className="lt-name">{own ? t("Tu fila", "Your row") : p.name}</b>
        <span className="src">{own ? t("así la leen", "this is how it is read") : es ? ROLE_LABEL[p.role].es : ROLE_LABEL[p.role].en}</span>
      </div>
      <dl className="lt-facts">
        <div data-k="committed"><dt>{t("Tiempo comprometido", "Committed time")}</dt><dd className={com.none ? "lt-none" : undefined}>{com.text}</dd></div>
        <div data-k="real"><dt>{t("Tiempo real de la sesión", "Real time of the session")}</dt><dd>{teamReal(W, es)}</dd></div>
        <div data-k="session"><dt>{t("Sesión del lunes", "Monday session")}</dt><dd>{teamSession(W, es).text}</dd></div>
        <div data-k="goals"><dt>{t("Objetivos y resultado", "Objectives and result")}</dt><dd className={n ? undefined : "lt-none"}>{teamGoals(W, es)}</dd></div>
        <div data-k="closed"><dt>{t("Cierre de la semana", "Closing of the week")}</dt><dd className={W.closed ? undefined : "lt-none"}>{closed(W)}</dd></div>
      </dl>

      {n > 0 && (
        <details className="lt-more" data-more="goals">
          <summary>{t(n === 1 ? "Ver el objetivo de la semana" : `Ver los ${n} objetivos de la semana`, n === 1 ? "See the objective of the week" : `See the ${n} objectives of the week`)}</summary>
          <ul className="lt-goals">
            {p.goals.map((g) => (
              <li key={g.id} data-result={g.result ?? "open"}>
                <div className="lt-goal-h">
                  <b>{g.text}</b>
                  {g.result ? <span className={`sig ${RESULT[g.result].sig}`}>{es ? RESULT[g.result].name.es : RESULT[g.result].name.en}</span> : <span className="sig dash">{es ? UNCONFIRMED.es : UNCONFIRMED.en}</span>}
                </div>
                <span className="lp-prog">{reviewProgressText(g.progress, es)}{g.frozen && <span className="src"> · {t("cifras guardadas al cerrar la semana", "figures kept when the week was closed")}</span>}</span>
                <span className="src">
                  {isGoalKind(g.kind) ? (es ? GOAL[g.kind].name.es : GOAL[g.kind].name.en) : g.kind}
                  {g.refLabel && t(` · Sobre: ${g.refLabel}`, ` · About: ${g.refLabel}`)}
                  {g.carried && (g.from ? t(` · Viene de la semana del ${wk(g.from)}`, ` · Comes from the week of ${wk(g.from)}`) : t(" · Viene de una semana anterior", " · Comes from an earlier week"))}
                  {g.carriedTo && t(` · Sigue en la semana del ${wk(g.carriedTo)}`, ` · Goes on in the week of ${wk(g.carriedTo)}`)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {h > 0 ? (
        <details className="lt-more" data-more="history">
          <summary>{own ? t(h === 1 ? "Tu semana anterior" : `Tus ${h} semanas anteriores`, h === 1 ? "Your earlier week" : `Your ${h} earlier weeks`) : t(h === 1 ? "Su semana anterior" : `Sus ${h} semanas anteriores`, h === 1 ? "Their earlier week" : `Their ${h} earlier weeks`)}</summary>
          <div className="tw-scroll">
            <table className="tw-table lt-hist">
              <thead>
                <tr>
                  <th>{t("Semana del", "Week of")}</th>
                  <th>{t("Comprometido", "Committed")}</th>
                  <th>{t("Tiempo real", "Real time")}</th>
                  <th>{t("Sesión", "Session")}</th>
                  <th>{t("Objetivos y resultado", "Objectives and result")}</th>
                  <th>{t("Cierre", "Closing")}</th>
                </tr>
              </thead>
              <tbody>
                {p.history.map((c) => (
                  <tr key={c.week} data-week={c.week}>
                    <th scope="row">{wk(c.week)}</th>
                    <td data-label={t("Comprometido", "Committed")}>{teamCommitted(c, es).text}</td>
                    <td data-label={t("Tiempo real", "Real time")}>{teamReal(c, es)}</td>
                    <td data-label={t("Sesión", "Session")}>{teamSession(c, es).text}</td>
                    <td data-label={t("Objetivos y resultado", "Objectives and result")}>{teamGoals(c, es)}</td>
                    <td data-label={t("Cierre", "Closing")}>{closed(c)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ) : (
        <p className="src lt-first">{own ? t("No hay semanas anteriores que mostrar: se cuentan desde tu primera semana con compromiso o con objetivos.", "There are no earlier weeks to show: they count from your first week with a commitment or with objectives.") : t("Aún sin semanas anteriores.", "No earlier weeks yet.")}</p>
      )}
    </li>
  );
}
