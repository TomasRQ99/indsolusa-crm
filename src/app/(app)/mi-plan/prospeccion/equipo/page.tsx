import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { addDays, today } from "@/lib/domain";
import { makeI18n } from "@/lib/i18n";
import { teamMonday } from "@/lib/monday-team";
import { LEADER_SEES, TEAM_PURPOSE } from "@/lib/monday-rules";
import { iso, parseWeek, weekStartOf } from "@/lib/week-rules";
import { MondayPerson } from "../MondayPerson";

// LUNES DE PROSPECCIÓN · «Lunes de prospección de mi equipo» (owner, 2026-12-22, delivery 3). One row per person the
// viewer accompanies: the time they committed, the real time of their Monday session, whether it was held, their
// objectives and how they ended, and their own earlier weeks. Gerencia and Dirección Comercial see everyone; a leader
// sees only their team. Who is shown is decided on the server from the signed-in person: the address carries only the
// week, never a person. Never the agenda, another block or a personal note. Support, not control: facts in neutral
// words, people in alphabetical order, each one read against their own weeks.
export default async function LunesEquipoPage({ searchParams }: { searchParams: Promise<{ w?: string }> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const i = makeI18n(user.lang);
  const { t, es } = i;
  const now = today();
  const start = parseWeek(sp.w, now);
  const thisWeek = weekStartOf(now);
  // Objectives are set for the week in course: a week that has not started has nothing to show yet.
  if (start > thisWeek) redirect("/mi-plan/prospeccion/equipo");
  const tm = await teamMonday(user, start, now);
  const C = tm.counts;

  const dm = new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { day: "numeric", month: "short", timeZone: "UTC" });
  const label = t(`Semana del ${dm.format(start)} al ${dm.format(addDays(start, 6))}`, `Week of ${dm.format(start)} to ${dm.format(addDays(start, 6))}`);
  const wk = iso(start);
  const own = `/mi-plan/prospeccion${tm.isCurrent ? "" : `?w=${wk}`}`;
  const weekWord = tm.isCurrent ? t("esta semana", "this week") : t("esa semana", "that week");
  const of = (n: number) => t(`de ${C.people}`, `of ${C.people}`) + (n === C.people && C.people > 1 ? t(" · todas", " · all") : "");

  const head = (
    <div className="ph">
      <div>
        <div className="crumb"><Link href="/mi-dia">{t("Mi día", "My day")}</Link> · <Link href={`/mi-plan?w=${wk}`}>{t("Mi semana", "My week")}</Link> · <Link href={own}>{t("Lunes de prospección", "Prospecting Monday")}</Link></div>
        <h1>{t("Lunes de prospección de mi equipo", "My team's Prospecting Monday")}</h1>
        <p>{es ? TEAM_PURPOSE.es : TEAM_PURPOSE.en}</p>
      </div>
    </div>
  );
  const nav = (
    <nav className="wk-nav" aria-label={t("Cambiar de semana", "Change week")}>
      <Link className="btn sm secondary" href={`/mi-plan/prospeccion/equipo?w=${iso(addDays(start, -7))}`}>{t("‹ Semana anterior", "‹ Previous week")}</Link>
      <b>{label}</b>
      {!tm.isCurrent && <Link className="btn sm secondary" href={`/mi-plan/prospeccion/equipo?w=${iso(addDays(start, 7))}`}>{t("Semana siguiente ›", "Next week ›")}</Link>}
      {!tm.isCurrent && <Link className="small" href="/mi-plan/prospeccion/equipo">{t("Volver a esta semana", "Back to this week")}</Link>}
      <Link className="small" href={own}>{t("Mi Lunes de prospección", "My Prospecting Monday")}</Link>
      <Link className="small" href={`/mi-plan/equipo?w=${wk}`}>{t("Semana de mi equipo", "My team's week")}</Link>
    </nav>
  );

  if (tm.people.length === 0) {
    return (
      <>
        {head}
        {nav}
        <section className="card mblock" data-empty="team">
          <p className="quiet-p">{t("Todavía no acompañas a nadie en SOLU. Cuando seas líder de un equipo, o alguien te tenga como su líder, el Lunes de prospección de esas personas aparece aquí.", "You do not accompany anyone in SOLU yet. When you lead a team, or someone has you as their leader, those people's Prospecting Monday appears here.")}</p>
          <p className="src">{t("Lo tuyo está en tu propio Lunes de prospección, y ahí mismo lees qué ven de ti.", "Yours is on your own Prospecting Monday, and there you read what is seen of you.")} <Link href={`${own}#lo-que-ven`}>{t("Ver lo que ven de mí", "See what is seen of me")}</Link></p>
        </section>
      </>
    );
  }

  return (
    <>
      {head}
      {nav}
      <p className="note lt-sees">{es ? LEADER_SEES.es : LEADER_SEES.en}</p>

      <section className="sum wk-sum lt-sum" aria-label={t("El equipo en la semana", "The team in the week")}>
        <div data-k="people">
          <span className="k">{t("Personas", "People")}</span><span className="v">{C.people}</span>
          <span className="s">{tm.scope === "all" ? t("todas las que trabajan en SOLU", "everyone who works in SOLU") : t("las que acompañas", "the ones you accompany")}</span>
        </div>
        <div data-k="committed">
          <span className="k">{t("Con compromiso", "With a commitment")}</span><span className="v">{C.committed}</span>
          <span className="s">{of(C.committed)}</span>
        </div>
        <div data-k="held">
          <span className="k">{t("Sesión hecha", "Session held")}</span><span className="v">{C.held}</span>
          <span className="s">{of(C.held)} · {weekWord}</span>
        </div>
        <div data-k="goals">
          <span className="k">{t("Con objetivos", "With objectives")}</span><span className="v">{C.withGoals}</span>
          <span className="s">{of(C.withGoals)} · {weekWord}</span>
        </div>
        <div data-k="closed">
          <span className="k">{t("Cerraron la semana", "Closed the week")}</span><span className="v">{C.closed}</span>
          <span className="s">{of(C.closed)}{tm.isCurrent ? t(" · la semana sigue", " · the week is still going") : ""}</span>
        </div>
      </section>

      <section className="card mblock" aria-labelledby="h-lt">
        <div className="bhead">
          <b id="h-lt">{t("CADA PERSONA: SU COMPROMISO, SU SESIÓN Y SUS OBJETIVOS", "EACH PERSON: THEIR COMMITMENT, THEIR SESSION AND THEIR OBJECTIVES")}</b>
          <span>{t("en orden alfabético: no es una clasificación", "in alphabetical order: it is not a ranking")}</span>
        </div>
        <ul className="lt-list">{tm.people.map((p) => <MondayPerson key={p.id} p={p} es={es} />)}</ul>
        <p className="src">{t("El resultado de cada objetivo es el que confirmó la persona; «Por confirmar» quiere decir que aún no lo ha dicho. «Sin compromiso definido» y «No ha cerrado la semana» son hechos, no una calificación. Una semana cerrada muestra las cifras guardadas en ese cierre. Las semanas anteriores de cada persona se cuentan desde su primera semana con compromiso o con objetivos.", "The result of each objective is the one the person confirmed; \"To confirm\" means they have not said it yet. \"No commitment set\" and \"Has not closed the week\" are facts, not a grade. A closed week shows the figures kept at that closing. Each person's earlier weeks count from their first week with a commitment or with objectives.")}</p>
      </section>
    </>
  );
}
