import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { addDays, today } from "@/lib/domain";
import { makeI18n } from "@/lib/i18n";
import { buildWeek } from "@/lib/week";
import { weekClose } from "@/lib/my-close";
import { mondayReview } from "@/lib/monday";
import { familyRows, OUTCOME, OUTCOMES, outcomeText, protectKey, versusAvg } from "@/lib/close-rules";
import { dayOf, FAMILY, hm, iso, parseWeek, weekStartOf } from "@/lib/week-rules";
import { FamIcon } from "../BlockDialog";
import { ProtectButton, WeekAsk } from "./WeekCloseActions";
import { MondayReview } from "./MondayReview";
import { LeaderReportNote } from "../informe-equipo/LeaderReportNote";

// MI SEMANA · «Cierre de la semana» (owner's document §25–§27): planned against real time in each family, what the
// week produced against the person's own average, and «Oportunidades de mejora» told as questions. It is the
// person's own closing, to learn and plan the next week better; it never compares anyone with anyone else.
export default async function CierreSemanaPage({ searchParams }: { searchParams: Promise<{ w?: string }> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const i = makeI18n(user.lang);
  const { t, es } = i;
  const now = today();
  const thisWeek = weekStartOf(now);
  const asked = parseWeek(sp.w, now);
  const start = asked > thisWeek ? thisWeek : asked;
  const [week, me] = await Promise.all([buildWeek(user, start, now), db.user.findUnique({ where: { id: user.id }, select: { createdAt: true } })]);
  // «Lunes de prospección»: the review of the commitment and the objectives is part of this closing, not another screen.
  const [c, monday] = await Promise.all([weekClose(user, week, now, me?.createdAt ?? addDays(now, -365)), mondayReview(user.id, start, now)]);

  const dm = new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { day: "numeric", month: "short", timeZone: "UTC" });
  const dw = new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const label = t(`Semana del ${dm.format(dayOf(c.start))} al ${dm.format(dayOf(c.end))}`, `Week of ${dm.format(dayOf(c.start))} to ${dm.format(dayOf(c.end))}`);
  // «La próxima semana» of an opportunity: the week after the one closed, never one already gone.
  const target = iso(addDays(start, 7) > thisWeek ? addDays(start, 7) : thisWeek);
  // Blocks already protected in that week from an opportunity: its button says so instead of offering them again.
  const done = new Set((await db.task.findMany({ where: { assigneeId: user.id, status: "OPEN", sourceKey: { startsWith: "protect:", endsWith: `:${target}` } }, select: { sourceKey: true } })).map((k) => k.sourceKey!));
  const rows = familyRows(c.plannedBy, c.realBy);
  const max = Math.max(1, ...rows.map((r) => Math.max(r.plan, r.real)));
  const w = (m: number) => `${Math.max(0, Math.min(100, (m / max) * 100))}%`;
  const famName = (k: keyof typeof FAMILY) => (es ? FAMILY[k].name.es : FAMILY[k].name.en);
  const trend = (k: (typeof OUTCOMES)[number]) => {
    const v = versusAvg(c.outcomes[k], c.avg ? c.avg[k] : null);
    if (v == null) return t("aún sin promedio", "no average yet");
    const avg = `${outcomeText(k, c.avg![k], es)} ${t("por semana", "a week")}`;
    return v === "up" ? t(`↑ por encima de tu promedio (${avg})`, `↑ above your average (${avg})`) : v === "down" ? t(`↓ por debajo de tu promedio (${avg})`, `↓ below your average (${avg})`) : t(`≈ como tu promedio (${avg})`, `≈ like your average (${avg})`);
  };

  // what a closing keeps of the week: the same for «Cerrar la semana» and for «Guardar las cifras de ahora»
  const figures = { planned: c.planned, executed: c.executed, moved: c.moved, plannedMin: c.plannedTotal, real: c.realTotal };

  return (
    <>
      <div className="ph">
        <div>
          <div className="crumb"><Link href="/mi-dia">{t("Mi día", "My day")}</Link> · <Link href={`/mi-plan?w=${c.start}`}>{t("Mi semana", "My week")}</Link></div>
          <h1>{t("Cierre de la semana", "Closing of the week")}</h1>
          <p>{t("Lo que planeaste y lo que pasó, para aprender y planear mejor la próxima semana. Es tu registro: no se usa para medir a nadie.", "What you planned and what happened, to learn and plan next week better. It is your own record: it is not used to measure anyone.")}</p>
        </div>
      </div>

      <nav className="wk-nav" aria-label={t("Cambiar de semana", "Change week")}>
        <Link className="btn sm secondary" href={`/mi-plan/cierre?w=${iso(addDays(start, -7))}`}>{t("‹ Semana anterior", "‹ Previous week")}</Link>
        <b>{label}</b>
        {start < thisWeek && <Link className="btn sm secondary" href={`/mi-plan/cierre?w=${iso(addDays(start, 7))}`}>{t("Semana siguiente ›", "Next week ›")}</Link>}
        <Link className="small" href={`/mi-plan?w=${c.start}`}>{t("Volver a Mi semana", "Back to My week")}</Link>
      </nav>
      {c.isCurrent && <p className="note">{t("La semana está en curso: las cifras se completan a medida que pasan los días.", "The week is in progress: the figures fill in as the days go by.")}</p>}

      <section className="card mblock" aria-labelledby="h-tiempo">
        <div className="bhead">
          <b id="h-tiempo">{t("TU TIEMPO: PLANEADO Y REAL, POR FAMILIA", "YOUR TIME: PLANNED AND REAL, BY FAMILY")}</b>
          <span>{t(`Planeaste ${hm(c.plannedTotal)} · trabajaste ${hm(c.realTotal)}${c.unplannedReal ? ` (incluye ${hm(c.unplannedReal)} de trabajo no planeado)` : ""} · ejecutaste ${c.executed} de ${c.planned} bloques${c.moved ? ` · ${c.moved} reprogramados` : ""}`, `You planned ${hm(c.plannedTotal)} · worked ${hm(c.realTotal)}${c.unplannedReal ? ` (includes ${hm(c.unplannedReal)} of unplanned work)` : ""} · did ${c.executed} of ${c.planned} blocks${c.moved ? ` · ${c.moved} rescheduled` : ""}`)}</span>
        </div>
        {rows.length === 0 ? (
          <p className="quiet-p">{t("Esta semana no tiene bloques ni tiempo real registrado. Planea en Mi semana y di tu tiempo en Mi día: el cierre se arma solo.", "This week has no blocks and no real time on record. Plan in My week and tell your time in My day: the closing puts itself together.")}</p>
        ) : (
          <>
            <div className="cw-legend" aria-hidden><span><i className="plan" />{t("Planeado", "Planned")}</span><span><i />{t("Real", "Real")}</span><span className="src">{t("El color es el de cada familia: claro = planeado, lleno = real.", "The colour is each family's: light = planned, solid = real.")}</span></div>
            <div className="cw-fams" role="img" aria-label={t("Tiempo planeado y real por familia; la tabla de abajo tiene las mismas cifras.", "Planned and real time by family; the table below has the same figures.")}>
              {rows.map((r) => (
                <div key={r.k} className="cw-row" data-fam={r.k}>
                  <b><FamIcon f={r.k} /> {famName(r.k)}</b>
                  <span className="cw-bars">
                    <span className="cw-bar plan" style={{ width: w(r.plan) }} data-zero={r.plan === 0 || undefined} title={t(`${famName(r.k)} · planeado ${hm(r.plan)}`, `${famName(r.k)} · planned ${hm(r.plan)}`)} />
                    <span className="cw-bar real" style={{ width: w(r.real) }} data-zero={r.real === 0 || undefined} title={t(`${famName(r.k)} · real ${hm(r.real)}`, `${famName(r.k)} · real ${hm(r.real)}`)} />
                  </span>
                  <span className="cw-v"><span>{t("plan", "plan")} {hm(r.plan)}</span><span>{t("real", "real")} {hm(r.real)}</span></span>
                </div>
              ))}
            </div>
            {c.realNone > 0 && <p className="src">{t(`${hm(c.realNone)} de tiempo real fue en bloques sin familia.`, `${hm(c.realNone)} of real time went to blocks with no family.`)}</p>}
            <details className="cw-table">
              <summary className="small">{t("Ver como tabla", "See as a table")}</summary>
              <table>
                <thead><tr><th>{t("Familia", "Family")}</th><th>{t("Planeado", "Planned")}</th><th>{t("Real", "Real")}</th><th>{t("Parte de tu tiempo real", "Share of your real time")}</th></tr></thead>
                <tbody>{rows.map((r) => <tr key={r.k}><td>{famName(r.k)}</td><td className="n">{hm(r.plan)}</td><td className="n">{hm(r.real)}</td><td className="n">{c.realTotal ? `${Math.round((r.real / c.realTotal) * 100)} %` : "—"}</td></tr>)}</tbody>
              </table>
            </details>
          </>
        )}
      </section>

      <section className="card mblock" aria-labelledby="h-res">
        <div className="bhead">
          <b id="h-res">{t("LO QUE PRODUJO LA SEMANA", "WHAT THE WEEK PRODUCED")}</b>
          <span>{c.weeksBack ? t(`frente a tu propio promedio de las ${c.weeksBack === 1 ? "última semana" : `últimas ${c.weeksBack} semanas`}`, `against your own average of the last ${c.weeksBack === 1 ? "week" : `${c.weeksBack} weeks`}`) : t("aún no hay semanas anteriores para comparar", "there are no earlier weeks to compare with yet")}</span>
        </div>
        <dl className="cw-out">
          {OUTCOMES.map((k) => (
            <div key={k}><dt>{es ? OUTCOME[k].name.es : OUTCOME[k].name.en}</dt><dd>{outcomeText(k, c.outcomes[k], es)}<small>{trend(k)}</small></dd></div>
          ))}
        </dl>
      </section>

      <MondayReview es={es} r={monday} again={c.closed ? { w: c.start, note: c.closed.note, via: c.closed.via, figures } : null} />

      <section className="card mblock" aria-labelledby="h-mejora">
        <div className="bhead">
          <b id="h-mejora">{t("OPORTUNIDADES DE MEJORA", "IMPROVEMENT OPPORTUNITIES")}</b>
          <span>{t("hechos de tu propio registro y una pregunta; tú decides", "facts from your own record and a question; you decide")}</span>
          <span className="grow" />
          <Link className="small" href="/comercial/mejora">{t("Ver tu camino de los últimos 90 días", "See your path over the last 90 days")}</Link>
        </div>
        {c.insights.length === 0 ? (
          <p className="quiet-p">{c.weeksBack < 2 ? t("Con pocas semanas de historia SOLU compara poco: las oportunidades aparecen a medida que registras tu tiempo y tus resultados.", "With few weeks of history SOLU compares little: opportunities appear as you record your time and results.") : t("Esta semana no hay nada que SOLU quiera preguntarte. Sigue así.", "This week there is nothing SOLU wants to ask you. Keep it up.")}</p>
        ) : (
          <ul className="cw-ins">
            {c.insights.map((x) => (
              <li key={x.key} data-kind={x.kind}>
                <p>{es ? x.fact.es : x.fact.en}</p>
                <p className="q">{es ? x.ask.es : x.ask.en}</p>
                {x.act && (
                  <div className="dy-acts">
                    {x.act.kind === "protect" && <ProtectButton es={es} family={x.act.family} activity={x.act.activity} w={target} already={done.has(protectKey(x.act.family, x.act.activity, target))} />}
                    {x.act.kind === "reserve" && <Link className="btn sm secondary" href="/profile#jornada">{t("Revisar mi reserva en Mi perfil", "Review my reserve in My profile")}</Link>}
                    {x.act.kind === "plan" && <Link className="btn sm secondary" href={`/mi-plan?w=${target}`}>{t("Planear la próxima semana", "Plan next week")}</Link>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        <LeaderReportNote userId={user.id} week={c.start} es={es} about="close" className="src" />
      </section>

      {c.notes.length > 0 && (
        <section className="card mblock" aria-labelledby="h-notas">
          <div className="bhead"><b id="h-notas">{t("LO QUE ANOTASTE AL CERRAR CADA DÍA", "WHAT YOU NOTED WHEN CLOSING EACH DAY")}</b></div>
          <ul className="cw-notes">{c.notes.map((n) => <li key={n.day}><span className="src">{dw.format(dayOf(n.day))}{n.via === "VOICE" ? " · 🎙" : ""}</span><span>{n.note}</span></li>)}</ul>
        </section>
      )}

      <section className="card mblock cz" aria-labelledby="h-cerrar">
        <div className="bhead"><b id="h-cerrar">{t("CERRAR LA SEMANA", "CLOSE THE WEEK")}</b></div>
        <WeekAsk es={es} w={c.start} closed={c.closed} figures={figures} />
      </section>
    </>
  );
}
