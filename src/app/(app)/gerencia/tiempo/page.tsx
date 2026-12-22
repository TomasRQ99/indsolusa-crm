import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { addDays, today } from "@/lib/domain";
import { makeI18n } from "@/lib/i18n";
import { ROLE_LABEL } from "@/lib/permissions";
import { functionWeek, monthStartOf, nextMonth, orgMonth } from "@/lib/team-week";
import { famLabel, opsMinutes, orgShares, sharePct, usdText, wasteLines, type FamMinutes } from "@/lib/team-week-rules";
import { familyRows, OUTCOME, OUTCOMES, outcomeText, versusAvg } from "@/lib/close-rules";
import { activityOf, FAMILIES, hm, iso, parseWeek, weekStartOf, type Family } from "@/lib/week-rules";
import { FamIcon } from "../../mi-plan/BlockDialog";

// GERENCIA · «Uso del tiempo» (owner's document §29–§31). Two views, both in totals:
//  · «Función comercial» (the Director, §29): the commercial function's week — capacity, time building the future,
//    proposals and decisions, Top 5, Month Movers, receivables, blockers, operational load, what SOLU could automate;
//  · «Organización» (Gerencia, §30–§31): where the whole organisation's time went in a month, by family and by
//    function, where it is lost, and which activities SOLU could take over.
// No person is named and no timer is shown: "No necesita ver el cronómetro individual salvo necesidad legítima."
type SP = { vista?: string; w?: string; m?: string };

export default async function UsoDelTiempoPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const user = await requireRole("GERENCIA", "DIRECTOR_COMERCIAL");
  const i = makeI18n(user.lang);
  const { t, es } = i;
  const now = today();
  const ger = user.role === "GERENCIA";
  // The Director sees the function; Gerencia sees the organisation first and can open the function.
  const view: "funcion" | "organizacion" = ger && sp.vista !== "funcion" ? "organizacion" : "funcion";

  const header = (
    <>
      <div className="ph">
        <div>
          <div className="crumb">{t("Gerencia", "Management")} · {t("Revisión", "Review")}</div>
          <h1>{t("Uso del tiempo", "Use of time")}</h1>
          <p>{t("Dónde se está usando el tiempo y qué podría hacer SOLU por las personas. Son sumas de lo que cada persona planea en Mi semana y registra en Mi día: aquí no aparece el nombre ni el cronómetro de nadie.", "Where time is being used and what SOLU could do for people. They are sums of what each person plans in My week and records in My day: nobody's name or timer appears here.")}</p>
        </div>
      </div>
      {ger && (
        <nav className="iv-tabs" aria-label={t("Vistas", "Views")}>
          <Link href="/gerencia/tiempo?vista=organizacion" className={view === "organizacion" ? "on" : ""}>{t("Organización · mes", "Organisation · month")}</Link>
          <Link href="/gerencia/tiempo?vista=funcion" className={view === "funcion" ? "on" : ""}>{t("Función comercial · semana", "Commercial function · week")}</Link>
        </nav>
      )}
    </>
  );
  const famName = (k: Family | "NONE") => famLabel(k, es);

  /** Planned against real time by family: thin bars in each family's colour, the same figures as a table. */
  const famChart = (planned: FamMinutes, real: FamMinutes, realTotal: number, who: { es: string; en: string }) => {
    const rows = familyRows(planned, real);
    if (rows.length === 0) return <p className="quiet-p">{t("No hay bloques ni tiempo real registrado en este periodo.", "There are no blocks and no real time on record in this period.")}</p>;
    const max = Math.max(1, ...rows.map((r) => Math.max(r.plan, r.real)));
    const w = (m: number) => `${Math.max(0, Math.min(100, (m / max) * 100))}%`;
    const planTotal = FAMILIES.reduce((s, f) => s + planned[f], 0);
    return (
      <>
        <div className="cw-legend" aria-hidden><span><i className="plan" />{t("Planeado", "Planned")}</span><span><i />{t("Real", "Real")}</span><span className="src">{t("El color es el de cada familia: claro = planeado, lleno = real.", "The colour is each family's: light = planned, solid = real.")}</span></div>
        <div className="cw-fams" role="img" aria-label={t("Tiempo planeado y real por familia; la tabla tiene las mismas cifras.", "Planned and real time by family; the table has the same figures.")}>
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
        {real.NONE > 0 && <p className="src">{t(`${hm(real.NONE)} de tiempo real fue en bloques sin familia.`, `${hm(real.NONE)} of real time went to blocks with no family.`)}</p>}
        <details className="cw-table">
          <summary className="small">{t("Ver como tabla", "See as a table")}</summary>
          <table>
            <thead><tr><th>{t("Familia", "Family")}</th><th>{t("Planeado", "Planned")}</th><th>{t("Parte de lo planeado", "Share of planned")}</th><th>{t("Real", "Real")}</th><th>{t(`Parte del tiempo real de ${who.es}`, `Share of ${who.en}'s real time`)}</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.k}><td>{famName(r.k)}</td><td className="n">{hm(r.plan)}</td><td className="n">{planTotal ? `${sharePct(r.plan, planTotal)} %` : "—"}</td><td className="n">{hm(r.real)}</td><td className="n">{realTotal ? `${sharePct(r.real, realTotal)} %` : "—"}</td></tr>)}</tbody>
          </table>
        </details>
      </>
    );
  };

  if (view === "funcion") {
    const start = parseWeek(sp.w, now);
    const thisWeek = weekStartOf(now);
    const f = await functionWeek(start, now);
    const T = f.totals;
    const dm = new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { day: "numeric", month: "short", timeZone: "UTC" });
    const label = t(`Semana del ${dm.format(start)} al ${dm.format(addDays(start, 6))}`, `Week of ${dm.format(start)} to ${dm.format(addDays(start, 6))}`);
    const current = start.getTime() === thisWeek.getTime();
    const link = (w: Date) => `/gerencia/tiempo?vista=funcion&w=${iso(w)}`;
    const futPlan = sharePct(T.byFamily.FUTURO, T.scheduled), futReal = sharePct(f.real.FUTURO, f.realTotal);
    const ops = sharePct(opsMinutes(T.byFamily), T.scheduled), opsReal = sharePct(opsMinutes(f.real), f.realTotal);
    const trend = (k: (typeof OUTCOMES)[number]) => {
      const v = versusAvg(f.outcomes[k], f.avg ? f.avg[k] : null);
      if (v == null) return t("aún sin promedio", "no average yet");
      const avg = `${outcomeText(k, f.avg![k], es)} ${t("por semana", "a week")}`;
      if (current) return t(`promedio: ${avg}`, `average: ${avg}`);
      return v === "up" ? t(`↑ por encima del promedio (${avg})`, `↑ above the average (${avg})`) : v === "down" ? t(`↓ por debajo del promedio (${avg})`, `↓ below the average (${avg})`) : t(`≈ como el promedio (${avg})`, `≈ like the average (${avg})`);
    };
    const dd = new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { day: "numeric", month: "short", timeZone: "UTC" });
    const dealList = (xs: typeof f.top5, empty: string) => xs.length === 0 ? <p className="quiet-p">{empty}</p> : (
      <ol className="tw-focus">
        {xs.map((d) => (
          <li key={d.dealId}>
            <Link href={`/deals/${d.dealId}`}>{d.code ?? t("Necesidad", "Need")} · {d.account}</Link>
            <span className="src">{d.solution ? `${d.solution} · ` : ""}{t("Eságara", "Eságara")} {usdText(d.esagara, es)}{d.nextDecision ? t(` · decisión ${dd.format(new Date(`${d.nextDecision}T00:00:00Z`))}`, ` · decision ${dd.format(new Date(`${d.nextDecision}T00:00:00Z`))}`) : ""}</span>
            <span className={d.minutes ? "tw-time" : "tw-time none"}>{d.minutes ? t(`${hm(d.minutes)} planeadas en la semana`, `${hm(d.minutes)} planned in the week`) : t("sin tiempo planeado en la semana", "no time planned in the week")}</span>
          </li>
        ))}
      </ol>
    );
    const resultName = (r: string) => (r === "BLOCKED" ? t("Bloqueado", "Blocked") : t("Necesita decisión", "Needs a decision"));
    const mm = new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { month: "long", year: "numeric", timeZone: "UTC" });

    return (
      <>
        {header}
        <nav className="wk-nav" aria-label={t("Cambiar de semana", "Change week")}>
          <Link className="btn sm secondary" href={link(addDays(start, -7))}>{t("‹ Semana anterior", "‹ Previous week")}</Link>
          <b>{label}</b>
          <Link className="btn sm secondary" href={link(addDays(start, 7))}>{t("Semana siguiente ›", "Next week ›")}</Link>
          {!current && <Link className="small" href="/gerencia/tiempo?vista=funcion">{t("Volver a esta semana", "Back to this week")}</Link>}
        </nav>
        {current && <p className="note">{t("La semana está en curso: el tiempo real y los resultados se completan a medida que pasan los días.", "The week is in progress: real time and results fill in as the days go by.")}</p>}

        <section className="sum wk-sum" aria-label={t("La función comercial en la semana", "The commercial function in the week")}>
          <div>
            <span className="k">{t("Capacidad comercial", "Commercial capacity")}</span><span className="v">{hm(T.available)}</span>
            <span className="s">{t(`${f.people === 1 ? "1 persona" : `${f.people} personas`} de la función · reserva ${hm(T.reserve)}`, `${f.people === 1 ? "1 person" : `${f.people} people`} in the function · reserve ${hm(T.reserve)}`)}</span>
          </div>
          <div>
            <span className="k">{t("Programado", "Scheduled")}</span><span className="v">{hm(T.scheduled)}</span>
            <span className="s">{T.available ? t(`${sharePct(T.scheduled, T.available)} % de la capacidad`, `${sharePct(T.scheduled, T.available)} % of capacity`) : "—"}{T.overPeople ? t(` · ${T.overPeople === 1 ? "1 persona" : `${T.overPeople} personas`} por encima de su capacidad`, ` · ${T.overPeople === 1 ? "1 person" : `${T.overPeople} people`} over capacity`) : ""}</span>
          </div>
          <div>
            <span className="k">{t("Tiempo en futuro", "Time on the future")}</span><span className="v">{T.scheduled ? `${futPlan} %` : "—"}</span>
            <span className="s">{t("de lo planeado", "of what is planned")}{f.realTotal ? t(` · ${futReal} % del tiempo real`, ` · ${futReal} % of real time`) : ""}</span>
          </div>
          <div>
            <span className="k">{t("Carga operativa", "Operational load")}</span><span className="v">{T.scheduled ? `${ops} %` : "—"}</span>
            <span className="s">{t("cumplir y administración, de lo planeado", "delivering and administration, of what is planned")}{f.realTotal ? t(` · ${opsReal} % del real`, ` · ${opsReal} % of real`) : ""}</span>
          </div>
          <div>
            <span className="k">{t("Tiempo real registrado", "Real time recorded")}</span><span className="v">{hm(f.realTotal)}</span>
            <span className="s">{T.unplannedPeople ? t(`${T.unplannedPeople === 1 ? "1 persona" : `${T.unplannedPeople} personas`} sin bloques todavía`, `${T.unplannedPeople === 1 ? "1 person" : `${T.unplannedPeople} people`} with no blocks yet`) : t("lo que cada persona dijo en Mi día", "what each person told in My day")}</span>
          </div>
        </section>

        <section className="card mblock" aria-labelledby="h-fam">
          <div className="bhead">
            <b id="h-fam">{t("TIEMPO DE LA FUNCIÓN: PLANEADO Y REAL, POR FAMILIA", "THE FUNCTION'S TIME: PLANNED AND REAL, BY FAMILY")}</b>
            <span>{t(`planeado ${hm(T.scheduled)} · real ${hm(f.realTotal)}`, `planned ${hm(T.scheduled)} · real ${hm(f.realTotal)}`)}</span>
          </div>
          {famChart(T.byFamily, f.real, f.realTotal, { es: "la función", en: "the function" })}
        </section>

        <section className="card mblock" aria-labelledby="h-res">
          <div className="bhead">
            <b id="h-res">{t("LO QUE PRODUJO LA SEMANA", "WHAT THE WEEK PRODUCED")}</b>
            <span>{f.avg ? t("frente al promedio de la función en las 8 semanas anteriores", "against the function's average over the previous 8 weeks") : t("aún no hay semanas anteriores para comparar", "there are no earlier weeks to compare with yet")}</span>
          </div>
          <dl className="cw-out">
            {OUTCOMES.map((k) => <div key={k}><dt>{es ? OUTCOME[k].name.es : OUTCOME[k].name.en}</dt><dd>{outcomeText(k, f.outcomes[k], es)}<small>{trend(k)}</small></dd></div>)}
          </dl>
        </section>

        <section className="card mblock" aria-labelledby="h-foco">
          <div className="bhead">
            <b id="h-foco">{t("TOP 5 Y LO QUE SE MUEVE ESTE MES", "TOP 5 AND WHAT MOVES THIS MONTH")}</b>
            <span>{t("los negocios de hoy, con el tiempo que tienen planeado en la semana mostrada", "today's deals, with the time planned for them in the week shown")}</span>
            <span className="grow" />
            <Link className="small" href="/comercial/foco">{t("Ver en Negocios de alto valor", "See in High-value deals")}</Link>
          </div>
          <div className="tw-two">
            <div><h3>{t("Top 5 por Eságara", "Top 5 by Eságara")}</h3>{dealList(f.top5, t("No hay negocios abiertos con Eságara.", "There are no open deals with Eságara."))}</div>
            <div><h3>{t("Month Movers", "Month Movers")}</h3>{dealList(f.movers, t("Este mes no hay negocios con una decisión cerca.", "This month there are no deals with a decision close."))}</div>
          </div>
        </section>

        <section className="card mblock" aria-labelledby="h-caja">
          <div className="bhead">
            <b id="h-caja">{t("CARTERA Y BLOQUEOS", "RECEIVABLES AND BLOCKERS")}</b>
            <span>{t("la cartera y las demoras del dinero son de hoy; los bloques detenidos, de la semana", "receivables and money delays are today's; the held-up blocks, the week's")}</span>
          </div>
          <dl className="cw-out">
            <div><dt>{t("Cartera abierta", "Open receivables")}</dt><dd>{usdText(f.cartera.open, es)}<small>{t(`${f.cartera.openN} ${f.cartera.openN === 1 ? "factura" : "facturas"} · `, `${f.cartera.openN} ${f.cartera.openN === 1 ? "invoice" : "invoices"} · `)}<Link href="/administracion/cobrar">{t("ver cuentas por cobrar", "see receivables")}</Link></small></dd></div>
            <div><dt>{t("Cartera vencida", "Overdue receivables")}</dt><dd>{usdText(f.cartera.overdue, es)}<small>{t(`${f.cartera.overdueN} ${f.cartera.overdueN === 1 ? "factura vencida" : "facturas vencidas"}`, `${f.cartera.overdueN} overdue ${f.cartera.overdueN === 1 ? "invoice" : "invoices"}`)}</small></dd></div>
            <div><dt>{t("Dinero detenido", "Money held up")}</dt><dd>{usdText(f.blockers.value, es)}<small>{t(`${f.blockers.n} ${f.blockers.n === 1 ? "demora abierta" : "demoras abiertas"} · `, `${f.blockers.n} open ${f.blockers.n === 1 ? "delay" : "delays"} · `)}<Link href="/comercial/fugas">{t("ver demoras del dinero", "see money delays")}</Link></small></dd></div>
          </dl>
          {f.blockers.top.length > 0 && (
            <ul className="tw-lines">
              {f.blockers.top.map((b) => <li key={b.id}><Link href={`/deals/${b.dealId}`}>{b.code ?? t("Necesidad", "Need")} · {b.account}</Link> <span className="src">{usdText(b.value, es)}</span>{b.narrative ? <span className="tw-why">{b.narrative}</span> : null}</li>)}
            </ul>
          )}
          {f.stopped.n > 0 ? (
            <>
              <p className="tw-p">{t(`${f.stopped.n === 1 ? "1 bloque de la función se cerró" : `${f.stopped.n} bloques de la función se cerraron`} en la semana como «Bloqueado» o «Necesita decisión».`, `${f.stopped.n === 1 ? "1 block of the function was" : `${f.stopped.n} blocks of the function were`} closed in the week as “Blocked” or “Needs a decision”.`)}{f.stopped.loose ? t(` ${f.stopped.loose} sin Necesidad.`, ` ${f.stopped.loose} with no Need.`) : ""}</p>
              {f.stopped.needs.length > 0 && <ul className="tw-lines">{f.stopped.needs.map((n) => <li key={n.dealId}><Link href={`/deals/${n.dealId}`}>{n.code ?? t("Necesidad", "Need")} · {n.account}</Link> <span className="src">{resultName(n.result)}</span></li>)}</ul>}
              <p className="tw-p q">{t("¿Qué respuesta o decisión destrabaría estos negocios?", "Which answer or decision would unblock these deals?")}</p>
            </>
          ) : <p className="src">{t("Ningún bloque de la función se cerró en la semana como «Bloqueado» o «Necesita decisión».", "No block of the function was closed in the week as “Blocked” or “Needs a decision”.")}</p>}
        </section>

        <section className="card mblock" aria-labelledby="h-auto">
          <div className="bhead">
            <b id="h-auto">{t("LO QUE SOLU PODRÍA AUTOMATIZAR", "WHAT SOLU COULD AUTOMATE")}</b>
            <span>{t(`tiempo real de la función en ${mm.format(f.month)}, en papeleo y seguimiento`, `the function's real time in ${mm.format(f.month)}, on paperwork and follow-up`)}</span>
            {ger && <><span className="grow" /><Link className="small" href={`/gerencia/tiempo?vista=organizacion&m=${iso(f.month).slice(0, 7)}`}>{t("Ver la organización completa", "See the whole organisation")}</Link></>}
          </div>
          {f.automation.length === 0 ? (
            <p className="quiet-p">{t("Ese mes, ninguna actividad de papeleo o seguimiento pasa de 1 hora en la función.", "That month, no paperwork or follow-up activity goes over 1 hour in the function.")}</p>
          ) : (
            <ul className="cw-ins">{f.automation.map((x) => <li key={x.key} data-kind="auto"><p>{es ? x.fact.es : x.fact.en}</p><p className="q">{es ? x.ask.es : x.ask.en}</p></li>)}</ul>
          )}
        </section>

        <p className="src" style={{ marginTop: 12 }}>
          {t("Esta vista no nombra a nadie. Cada líder ve la semana planeada de las personas que acompaña en ", "This view names nobody. Each leader sees the planned week of the people they accompany in ")}
          <Link href={`/mi-plan/equipo?w=${iso(start)}`}>{t("Semana de mi equipo", "My team's week")}</Link>.
        </p>
      </>
    );
  }

  // ---------------- Organisation · month ----------------
  // A monthly review looks at the last complete month during the first week of a new month (as in Insights).
  const thisMonth = monthStartOf(now);
  const defMonth = now.getUTCDate() < 8 ? monthStartOf(addDays(thisMonth, -1)) : thisMonth;
  const asked = sp.m && /^\d{4}-\d{2}$/.test(sp.m) ? new Date(`${sp.m}-01T00:00:00Z`) : defMonth;
  const month = Number.isNaN(asked.getTime()) || asked > thisMonth ? defMonth : asked;
  const o = await orgMonth(month, now);
  const mm = new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  const mlink = (d: Date) => `/gerencia/tiempo?vista=organizacion&m=${iso(d).slice(0, 7)}`;
  const S = orgShares(o.real, o.planned);
  const basisWord = S.basis === "real" ? t("del tiempo real", "of real time") : t("de lo planeado", "of what is planned");
  const realTotal = o.waste.real;
  const waste = wasteLines(o.waste);
  const roles = Object.keys(o.peopleByRole).sort((a, b) => (Object.keys(ROLE_LABEL).indexOf(a) - Object.keys(ROLE_LABEL).indexOf(b)));
  const roleName = (r: string) => { const l = (ROLE_LABEL as Record<string, { es: string; en: string }>)[r]; return l ? (es ? l.es : l.en) : r; };
  const sumFam = (m: FamMinutes) => FAMILIES.reduce((s, k) => s + m[k], 0) + m.NONE;
  const actName = (k: string | null) => { const a = activityOf(k); return a ? (es ? a.es : a.en) : t("Sin actividad elegida", "No activity chosen"); };
  const TILES: { f: Family; label: { es: string; en: string } }[] = [
    { f: "FUTURO", label: { es: "Tiempo en futuro", en: "Time on the future" } },
    { f: "CONVERTIR", label: { es: "Tiempo en convertir", en: "Time converting" } },
    { f: "CUMPLIR", label: { es: "Tiempo en cumplimiento", en: "Time delivering" } },
    { f: "CAJA", label: { es: "Tiempo en caja", en: "Time on cash" } },
    { f: "RECURSOS", label: { es: "Tiempo en administración", en: "Time on administration" } },
  ];
  const famMin = S.basis === "real" ? o.real : o.planned;

  return (
    <>
      {header}
      <nav className="wk-nav" aria-label={t("Cambiar de mes", "Change month")}>
        <Link className="btn sm secondary" href={mlink(monthStartOf(addDays(month, -1)))}>{t("‹ Mes anterior", "‹ Previous month")}</Link>
        <b>{mm.format(month)}</b>
        {month < thisMonth && <Link className="btn sm secondary" href={mlink(nextMonth(month))}>{t("Mes siguiente ›", "Next month ›")}</Link>}
        {month.getTime() !== thisMonth.getTime() && <Link className="small" href={mlink(thisMonth)}>{t("Ir a este mes", "Go to this month")}</Link>}
      </nav>
      <p className="note">
        {S.basis === "real"
          ? t(`${o.withTime} de ${o.people} personas registraron tiempo real en ${mm.format(month)} (${hm(realTotal)}). Las partes salen de ese tiempo: entre más personas digan su tiempo en Mi día, más fiel es la imagen.`, `${o.withTime} of ${o.people} people recorded real time in ${mm.format(month)} (${hm(realTotal)}). The shares come from that time: the more people tell their time in My day, the truer the picture.`)
          : t(`Todavía no hay tiempo real registrado en ${mm.format(month)}: las partes salen de lo planeado en Mi semana.`, `There is no real time recorded in ${mm.format(month)} yet: the shares come from what was planned in My week.`)}
      </p>

      <section className="sum wk-sum" aria-label={t("¿Dónde está usando su tiempo la organización?", "Where is the organisation using its time?")}>
        {TILES.map((x) => (
          <div key={x.f} data-fam={x.f} className="tw-tile">
            <span className="k"><FamIcon f={x.f} /> {es ? x.label.es : x.label.en}</span><span className="v">{S.total ? `${S.share[x.f]} %` : "—"}</span>
            <span className="s">{hm(famMin[x.f])} {basisWord}</span>
          </div>
        ))}
      </section>

      <section className="card mblock" aria-labelledby="h-ofam">
        <div className="bhead">
          <b id="h-ofam">{t("¿DÓNDE ESTÁ USANDO SU TIEMPO LA ORGANIZACIÓN?", "WHERE IS THE ORGANISATION USING ITS TIME?")}</b>
          <span>{t(`planeado ${hm(sumFam(o.planned))} · real ${hm(realTotal)}`, `planned ${hm(sumFam(o.planned))} · real ${hm(realTotal)}`)}</span>
        </div>
        {famChart(o.planned, o.real, realTotal, { es: "la organización", en: "the organisation" })}
      </section>

      <section className="card mblock" aria-labelledby="h-roles">
        <div className="bhead">
          <b id="h-roles">{t("POR FUNCIÓN", "BY FUNCTION")}</b>
          <span>{t("parte del tiempo real de cada función en cada familia", "share of each function's real time in each family")}</span>
        </div>
        <div className="tw-scroll">
          <table className="tw-table">
            <thead>
              <tr>
                <th>{t("Función", "Function")}</th><th className="n">{t("Personas", "People")}</th><th className="n">{t("Tiempo real", "Real time")}</th>
                {FAMILIES.map((f) => <th key={f} data-fam={f} title={famName(f)}><FamIcon f={f} /> {famName(f)}</th>)}
              </tr>
            </thead>
            <tbody>
              {roles.map((r) => {
                const m = o.byRole[r], tot = m ? sumFam(m) : 0;
                return (
                  <tr key={r} data-role={r}>
                    <th scope="row">{roleName(r)}</th>
                    <td className="n">{o.peopleByRole[r]}</td>
                    <td className="n">{tot ? hm(tot) : "—"}</td>
                    {FAMILIES.map((f) => {
                      const v = m?.[f] ?? 0, s = sharePct(v, tot);
                      return <td key={f} data-fam={f} className="tw-f" title={`${roleName(r)} · ${famName(f)}: ${hm(v)}${tot ? ` · ${s} %` : ""}`}>{v > 0 ? <><span className="tw-v">{s} %</span>{" "}<span className="tw-pct">{hm(v)}</span><span className="tw-bar" aria-hidden><i style={{ width: `${s}%` }} /></span></> : <span className="tw-none">—</span>}</td>;
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="src">{t("Una función con una sola persona muestra el tiempo de esa persona. Las funciones sin tiempo real registrado aparecen con «—».", "A function with one person shows that person's time. Functions with no real time recorded show “—”.")}</p>
      </section>

      <section className="card mblock" aria-labelledby="h-waste">
        <div className="bhead">
          <b id="h-waste">{t("DÓNDE SE PIERDE TIEMPO", "WHERE TIME IS LOST")}</b>
          <span>{t("no es culpa de nadie: son lugares para mirar", "it is nobody's fault: they are places to look")}</span>
        </div>
        {waste.length === 0 ? (
          <p className="quiet-p">{t("Este mes no hay trabajo no planeado, bloques innecesarios, reprogramaciones ni bloques detenidos registrados.", "This month there is no unplanned work, unneeded blocks, reschedules or held-up blocks on record.")}</p>
        ) : (
          <ul className="cw-ins">{waste.map((x) => <li key={x.key} data-waste={x.key}><p>{es ? x.text.es : x.text.en}</p><p className="q">{es ? x.ask.es : x.ask.en}</p></li>)}</ul>
        )}
      </section>

      <section className="card mblock" aria-labelledby="h-oauto">
        <div className="bhead">
          <b id="h-oauto">{t("LO QUE SOLU PODRÍA AUTOMATIZAR", "WHAT SOLU COULD AUTOMATE")}</b>
          <span>{t("actividades de papeleo, confirmaciones y seguimiento, desde 1 hora en el mes", "paperwork, confirmation and follow-up activities, from 1 hour in the month")}</span>
        </div>
        {o.automation.length === 0 ? (
          <p className="quiet-p">{t("Este mes ninguna actividad de papeleo o seguimiento pasa de 1 hora.", "This month no paperwork or follow-up activity goes over 1 hour.")}</p>
        ) : (
          <ul className="cw-ins">{o.automation.map((x) => <li key={x.key} data-kind="auto"><p>{es ? x.fact.es : x.fact.en}</p><p className="q">{es ? x.ask.es : x.ask.en}</p></li>)}</ul>
        )}
        {o.waste.noActivity > 0 && <p className="src">{t(`${hm(o.waste.noActivity)} de tiempo real fue en bloques sin actividad elegida: cuando cada bloque dice su actividad, SOLU puede decir mejor qué automatizar.`, `${hm(o.waste.noActivity)} of real time went to blocks with no activity chosen: when each block says its activity, SOLU can tell better what to automate.`)}</p>}
        {o.rows.length > 0 && (
          <details className="cw-table">
            <summary className="small">{t("Ver todas las actividades del mes", "See every activity of the month")}</summary>
            <table>
              <thead><tr><th>{t("Actividad", "Activity")}</th><th>{t("Familia", "Family")}</th><th>{t("Tiempo real", "Real time")}</th><th>{t("Personas", "People")}</th><th>{t("Bloques", "Blocks")}</th><th>{t("Papeleo o seguimiento", "Paperwork or follow-up")}</th></tr></thead>
              <tbody>{o.rows.map((r) => <tr key={r.key ?? "-"}><td>{actName(r.key)}</td><td>{r.family ? famName(r.family) : "—"}</td><td className="n">{hm(r.minutes)}</td><td className="n">{r.people}</td><td className="n">{r.blocks}</td><td>{r.candidate ? t("Sí", "Yes") : "—"}</td></tr>)}</tbody>
            </table>
          </details>
        )}
      </section>

      <p className="src" style={{ marginTop: 12 }}>{t("Sumas del tiempo que cada persona planea en Mi semana y registra en Mi día. Esta página no muestra nombres.", "Sums of the time each person plans in My week and records in My day. This page shows no names.")}</p>
    </>
  );
}
