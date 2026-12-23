import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { addDays, today } from "@/lib/domain";
import { makeI18n } from "@/lib/i18n";
import { teamWeek } from "@/lib/team-week";
import { famLabel, opsMinutes, sharePct, usdText, type PersonLoad } from "@/lib/team-week-rules";
import { FAMILIES, hm, iso, parseWeek, weekStartOf, type Family } from "@/lib/week-rules";
import { FamIcon } from "../BlockDialog";

// MI SEMANA · «Semana de mi equipo» (owner's document §28): how the week of each person the leader accompanies is
// PLANNED — capacity, load, hours by family — and what is worth a look (a saturated person, little time building the
// future, too much operational load, big deals with no time, a week not planned yet). Never a block, a meeting,
// a minute or a timer: "La finalidad NO es controlar minuto a minuto a la persona."
export default async function SemanaEquipoPage({ searchParams }: { searchParams: Promise<{ w?: string }> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const i = makeI18n(user.lang);
  const { t, es } = i;
  const now = today();
  const start = parseWeek(sp.w, now);
  const thisWeek = weekStartOf(now);
  const tw = await teamWeek(user, start, now);
  const T = tw.totals;

  const dm = new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { day: "numeric", month: "short", timeZone: "UTC" });
  const label = t(`Semana del ${dm.format(start)} al ${dm.format(addDays(start, 6))}`, `Week of ${dm.format(start)} to ${dm.format(addDays(start, 6))}`);
  const wk = iso(start);
  const nav = (
    <nav className="wk-nav" aria-label={t("Cambiar de semana", "Change week")}>
      <Link className="btn sm secondary" href={`/mi-plan/equipo?w=${iso(addDays(start, -7))}`}>{t("‹ Semana anterior", "‹ Previous week")}</Link>
      <b>{label}</b>
      <Link className="btn sm secondary" href={`/mi-plan/equipo?w=${iso(addDays(start, 7))}`}>{t("Semana siguiente ›", "Next week ›")}</Link>
      {start.getTime() !== thisWeek.getTime() && <Link className="small" href="/mi-plan/equipo">{t("Volver a esta semana", "Back to this week")}</Link>}
      <Link className="small" href={`/mi-plan?w=${wk}`}>{t("Volver a Mi semana", "Back to My week")}</Link>
      {start <= thisWeek && <Link className="small" href={`/mi-plan/prospeccion/equipo${start.getTime() === thisWeek.getTime() ? "" : `?w=${wk}`}`}>{t("Lunes de mi equipo", "My team's Monday")}</Link>}
    </nav>
  );
  const head = (
    <div className="ph">
      <div>
        <div className="crumb"><Link href="/mi-dia">{t("Mi día", "My day")}</Link> · <Link href={`/mi-plan?w=${wk}`}>{t("Mi semana", "My week")}</Link></div>
        <h1>{t("Semana de mi equipo", "My team's week")}</h1>
        <p>{t("Cómo está planeada la semana de las personas que acompañas: su capacidad, su carga y a qué va su tiempo. Es para ayudar a tiempo, no para controlar minuto a minuto: no muestra bloques, reuniones ni cronómetros de nadie.", "How the week of the people you accompany is planned: their capacity, their load and where their time goes. It is for helping in time, not for checking minute by minute: it shows nobody's blocks, meetings or timers.")}</p>
      </div>
    </div>
  );

  if (tw.people.length === 0) {
    return (
      <>
        {head}
        {nav}
        <section className="card mblock">
          <p className="quiet-p">{t("Todavía no acompañas a nadie en SOLU. Cuando seas líder de un equipo, o alguien te tenga como su líder, la semana de esas personas aparece aquí.", "You do not accompany anyone in SOLU yet. When you lead a team, or someone has you as their leader, those people's week appears here.")}</p>
        </section>
      </>
    );
  }

  // The team bar: the planned hours by family, then what is free, then the reserve at the end of the capacity.
  const total = Math.max(1, T.available, T.scheduled);
  const pc = (m: number) => `${(m / total) * 100}%`;
  const fams = [...FAMILIES.map((f) => ({ key: f as string, f: f as Family | null, minutes: T.byFamily[f] })), ...(T.byFamily.NONE ? [{ key: "NONE", f: null, minutes: T.byFamily.NONE }] : [])];
  const name = (f: Family | null) => famLabel(f ?? "NONE", es);
  const away = tw.people.reduce((s, p) => s + p.awayDays, 0);
  const planned = tw.people.filter((p) => p.scheduled > 0).length;
  const failed = tw.people.filter((p) => p.outlook === "failed");
  const noOutlook = tw.people.filter((p) => p.outlook === "off").length;
  const weekWord = tw.current ? t("esta semana", "this week") : t("en esa semana", "that week");

  const famCell = (p: Pick<PersonLoad, "byFamily" | "scheduled">, f: Family) => {
    const m = p.byFamily[f], s = sharePct(m, p.scheduled);
    return (
      <td key={f} data-fam={f} className="tw-f" title={t(`${famLabel(f, true)}: ${hm(m)} · ${s} % de la semana planeada`, `${famLabel(f, false)}: ${hm(m)} · ${s} % of the planned week`)}>
        {m > 0 ? <><span className="tw-v">{hm(m)}</span>{" "}<span className="tw-pct">{s} %</span><span className="tw-bar" aria-hidden><i style={{ width: `${s}%` }} /></span></> : <span className="tw-none">—</span>}
      </td>
    );
  };
  const capCell = (p: Pick<PersonLoad, "available" | "scheduled" | "over" | "free" | "reserveUsed" | "byFamily"> & { awayDays?: number; overPeople?: number }) => {
    const team = p.overPeople != null;
    const fill = p.available > 0 ? Math.min(100, (p.scheduled / Math.max(p.available, p.scheduled)) * 100) : p.scheduled > 0 ? 100 : 0;
    const cap = !team && p.over > 0 ? (p.available / p.scheduled) * 100 : null;
    const state = team
      ? (p.overPeople ? t(`${p.overPeople === 1 ? "1 persona" : `${p.overPeople} personas`} por encima de su capacidad`, `${p.overPeople === 1 ? "1 person" : `${p.overPeople} people`} over capacity`) : t(`libre ${hm(p.free)}`, `free ${hm(p.free)}`))
      : p.available === 0 && p.scheduled === 0
      ? t(`sin jornada ${weekWord}`, `no working time ${weekWord}`)
      : p.over > 0
        ? t(`${hm(p.over)} por encima de la capacidad`, `${hm(p.over)} over capacity`)
        : p.scheduled === 0
          ? t("sin bloques todavía", "no blocks yet")
          : p.reserveUsed > 0
            ? t(`usa ${hm(p.reserveUsed)} de la reserva`, `uses ${hm(p.reserveUsed)} of the reserve`)
            : t(`libre ${hm(p.free)}`, `free ${hm(p.free)}`);
    const aw = p.awayDays ? t(` · ${p.awayDays === 1 ? "1 día" : `${p.awayDays} días`} de ausencia`, ` · ${p.awayDays === 1 ? "1 day" : `${p.awayDays} days`} away`) : "";
    const none = p.byFamily.NONE ? t(` · ${hm(p.byFamily.NONE)} sin familia`, ` · ${hm(p.byFamily.NONE)} with no family`) : "";
    return (
      <td className="tw-cap" data-tone={!team && p.over > 0 ? "attn" : undefined}>
        <span className="tw-v">{t(`${hm(p.scheduled)} de ${hm(p.available)}`, `${hm(p.scheduled)} of ${hm(p.available)}`)}</span>
        <span className="tw-bar tw-load" aria-hidden>{fill > 0 && <i style={{ width: `${fill}%` }} />}{cap != null && <b style={{ left: `${cap}%` }} />}</span>
        <span className={team && p.overPeople ? "src tw-attn" : "src"}>{state}{aw}{none}</span>
      </td>
    );
  };

  return (
    <>
      {head}
      {nav}
      {!tw.current && start > thisWeek && <p className="note">{t("Es una semana que viene: muestra lo que cada persona ya planeó.", "It is a week to come: it shows what each person has already planned.")}</p>}

      <section className="sum wk-sum" aria-label={t("El equipo en la semana", "The team in the week")}>
        <div>
          <span className="k">{t("Personas", "People")}</span><span className="v">{T.people}</span>
          <span className="s">{t(`${planned} con bloques ${weekWord}`, `${planned} with blocks ${weekWord}`)}{away ? t(` · ${away === 1 ? "1 día" : `${away} días`} de ausencia aprobada`, ` · ${away === 1 ? "1 day" : `${away} days`} of approved absence`) : ""}</span>
        </div>
        <div>
          <span className="k">{t("Capacidad disponible", "Available capacity")}</span><span className="v">{hm(T.available)}</span>
          <span className="s">{t("jornadas, menos reuniones, festivos y ausencias", "working time, less meetings, holidays and absences")}</span>
        </div>
        <div>
          <span className="k">{t("Programado", "Scheduled")}</span><span className="v">{hm(T.scheduled)}</span>
          <span className="s">{T.available ? t(`${sharePct(T.scheduled, T.available)} % de la capacidad`, `${sharePct(T.scheduled, T.available)} % of capacity`) : "—"}</span>
        </div>
        <div>
          <span className="k">{t("Reserva para urgencias", "Reserve for urgencies")}</span><span className="v">{hm(T.reserve)}</span>
          <span className="s">{t("la de cada persona, sumada", "each person's, added up")}</span>
        </div>
        <div>
          <span className="k">{t("Libre", "Free")}</span><span className="v">{hm(T.free)}</span>
          <span className="s">{T.overPeople > 0 ? t(`${T.overPeople === 1 ? "1 persona está" : `${T.overPeople} personas están`} por encima de su capacidad`, `${T.overPeople === 1 ? "1 person is" : `${T.overPeople} people are`} over capacity`) : t("después de los bloques y la reserva", "after the blocks and the reserve")}</span>
        </div>
      </section>

      <section className="wk-strip" aria-labelledby="tw-strip-h">
        <h2 id="tw-strip-h">{t("¿A qué va la semana del equipo?", "Where does the team's week go?")}</h2>
        <div className="wk-bar" role="img" aria-label={t(`Programado ${hm(T.scheduled)} de ${hm(T.available)} disponibles; reserva para urgencias ${hm(T.reserve)}.`, `Scheduled ${hm(T.scheduled)} of ${hm(T.available)} available; reserve for urgencies ${hm(T.reserve)}.`)}>
          {T.reserve > 0 && <i className="wk-bar-res" style={{ left: pc(T.available - T.reserve), width: pc(T.reserve) }} title={t(`Reserva para urgencias: ${hm(T.reserve)}`, `Reserve for urgencies: ${hm(T.reserve)}`)} />}
          <div className="wk-bar-segs">
            {fams.filter((x) => x.minutes > 0).map((x) => <i key={x.key} data-fam={x.key} style={{ width: pc(x.minutes) }} title={`${name(x.f)}: ${hm(x.minutes)}`} />)}
          </div>
          {T.over > 0 && T.scheduled > T.available && <i className="wk-bar-cap" style={{ left: pc(T.available) }} title={t(`Capacidad disponible: ${hm(T.available)}`, `Available capacity: ${hm(T.available)}`)} />}
        </div>
        <ul className="wk-legend">
          {fams.map((x) => <li key={x.key} data-fam={x.key}><i className="wk-dot" data-fam={x.key} /><FamIcon f={x.f} /> {name(x.f)} <b className="val">{hm(x.minutes)}</b><span className="src">{x.minutes && T.scheduled ? ` · ${sharePct(x.minutes, T.scheduled)} %` : ""}</span></li>)}
          {T.reserve > 0 && <li><i className="wk-dot wk-dot-res" /> {t("Reserva para urgencias", "Reserve for urgencies")} <b className="val">{hm(T.reserve)}</b></li>}
        </ul>
      </section>

      <section className="card mblock" aria-labelledby="h-personas">
        <div className="bhead">
          <b id="h-personas">{t("CADA PERSONA: CAPACIDAD, CARGA Y A QUÉ VA SU SEMANA", "EACH PERSON: CAPACITY, LOAD AND WHERE THE WEEK GOES")}</b>
          <span>{t("horas planeadas en bloques y su parte de la semana planeada", "hours planned in blocks and their share of the planned week")}</span>
        </div>
        <div className="tw-scroll">
          <table className="tw-table">
            <thead>
              <tr>
                <th>{t("Persona", "Person")}</th>
                {FAMILIES.map((f) => <th key={f} data-fam={f} title={famLabel(f, es)}><FamIcon f={f} /> {es ? COL[f].es : COL[f].en}</th>)}
                <th>{t("Capacidad y carga", "Capacity and load")}</th>
              </tr>
            </thead>
            <tbody>
              {tw.people.map((p) => (
                <tr key={p.id} data-person={p.id}>
                  <th scope="row">{p.name}</th>
                  {FAMILIES.map((f) => famCell(p, f))}
                  {capCell(p)}
                </tr>
              ))}
            </tbody>
            {tw.people.length > 1 && (
              <tfoot>
                <tr>
                  <th scope="row">{t("Equipo", "Team")}</th>
                  {FAMILIES.map((f) => famCell(T, f))}
                  {capCell(T)}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        <p className="src">{t(`Operación (cumplir y administración) del equipo: ${hm(opsMinutes(T.byFamily))}${T.scheduled ? ` · ${sharePct(opsMinutes(T.byFamily), T.scheduled)} % de lo planeado` : ""}. Las personas van en orden alfabético: no es una clasificación.`, `Operations (delivering and administration) of the team: ${hm(opsMinutes(T.byFamily))}${T.scheduled ? ` · ${sharePct(opsMinutes(T.byFamily), T.scheduled)} % of what is planned` : ""}. People are in alphabetical order: it is not a ranking.`)}</p>
      </section>

      <section className="card mblock" aria-labelledby="h-mirar">
        <div className="bhead">
          <b id="h-mirar">{t("LO QUE CONVIENE MIRAR", "WHAT IS WORTH A LOOK")}</b>
          <span>{t("un hecho y una pregunta para conversarla con la persona", "a fact and a question to talk over with the person")}</span>
        </div>
        {tw.flags.length === 0 ? (
          <p className="quiet-p">{t(`Nada que mirar ${weekWord}: nadie está por encima de su capacidad y los negocios más grandes tienen tiempo.`, `Nothing to look at ${weekWord}: nobody is over capacity and the biggest deals have time.`)}</p>
        ) : (
          <ul className="cw-ins">
            {tw.flags.map((x) => (
              <li key={x.key} data-kind={x.kind} data-flag={x.key.split(":")[0]}>
                <p>{es ? x.fact.es : x.fact.en}</p>
                {x.deals && x.deals.length > 0 && (
                  <ul className="tw-deals">
                    {x.deals.map((d) => <li key={d.dealId}><Link href={`/deals/${d.dealId}`}>{d.code ?? t("Necesidad", "Need")} · {d.account}</Link> <span className="src">{t("Eságara", "Eságara")} {usdText(d.esagara, es)}</span></li>)}
                  </ul>
                )}
                <p className="q">{es ? x.ask.es : x.ask.en}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {failed.length > 0 && <p className="note attn">{t(`No se pudo leer el Outlook de ${failed.map((p) => p.name).join(", ")}: su capacidad no descuenta sus reuniones y puede ser menor.`, `${failed.map((p) => p.name).join(", ")}'s Outlook could not be read: their capacity does not take out their meetings and may be lower.`)}</p>}
      <p className="src" style={{ marginTop: 12 }}>
        {t("Cada persona planea en su Mi semana; aquí solo se suman sus bloques. Las reuniones de Outlook y los días de ausencia aprobados ya están descontados de la capacidad, sin mostrar cuáles son.", "Each person plans in their My week; here their blocks are only added up. Outlook meetings and approved days off are already taken out of capacity, without showing which they are.")}
        {noOutlook ? t(` Para ${noOutlook === 1 ? "1 persona sin Outlook conectado" : `${noOutlook} personas sin Outlook conectado`} la capacidad no descuenta reuniones.`, ` For ${noOutlook === 1 ? "1 person with no Outlook connected" : `${noOutlook} people with no Outlook connected`} capacity does not take out meetings.`) : ""}
        {" "}{t("Para ver el tiempo de la función en conjunto:", "To see the function's time as a whole:")} {user.role === "GERENCIA" || user.role === "DIRECTOR_COMERCIAL" ? <Link href={`/gerencia/tiempo?vista=funcion&w=${wk}`}>{t("Uso del tiempo", "Use of time")}</Link> : t("lo ve el Director Comercial y la Gerencia.", "the Commercial Director and Management see it.")}
      </p>
    </>
  );
}

/** Column heads in the owner's words (§28: «Persona | Futuro | Conversión | Cumplimiento | Caja | Capacidad»). */
const COL: Record<Family, { es: string; en: string }> = {
  FUTURO: { es: "Futuro", en: "Future" },
  CONVERTIR: { es: "Conversión", en: "Conversion" },
  CUMPLIR: { es: "Cumplimiento", en: "Delivery" },
  CAJA: { es: "Caja", en: "Cash" },
  RECURSOS: { es: "Administración", en: "Administration" },
};
