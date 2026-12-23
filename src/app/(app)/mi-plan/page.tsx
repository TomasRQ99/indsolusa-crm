import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { addDays, today } from "@/lib/domain";
import { makeI18n } from "@/lib/i18n";
import { buildWeek } from "@/lib/week";
import { teamScope } from "@/lib/team-week";
import { dayOf, FAMILIES, FAMILY, hm, iso, parseWeek } from "@/lib/week-rules";
import { OutlookNote } from "@/components/OutlookNote";
import { pushPlanToOutlook } from "./actions";
import { FamIcon } from "./BlockDialog";
import { WeekBoard } from "./WeekBoard";

// MI SEMANA (owner's document «Mi Día & Mi Semana», 2026-12-21): the week by hours, with its work blocks in five
// families, the capacity really available, the time kept for urgencies, what SOLU suggests and Mis Top 5.
// It replaces Mi Plan in the same place. It plans; it never measures anyone.
export default async function MiSemanaPage({ searchParams }: { searchParams: Promise<{ w?: string; cal?: string; outlook?: string }> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const i = makeI18n(user.lang);
  const { t } = i;
  const now = today();
  const start = parseWeek(sp.w, now);
  const [week, deals, accounts, team] = await Promise.all([
    buildWeek(user, start, now),
    db.deal.findMany({ where: { ownerId: user.id, internal: false, stage: { not: "LOST" }, resultAchievedAt: null, code: { not: null } }, select: { code: true, title: true, account: { select: { name: true } } }, orderBy: { updatedAt: "desc" }, take: 120 }),
    db.account.findMany({ where: { ownerId: user.id, internal: false }, select: { name: true }, orderBy: { name: "asc" }, take: 300 }),
    teamScope(user),
  ]);
  const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
  const links = [...deals.map((d) => `${d.code} · ${d.account.name} · ${cut(d.title, 60)}`), ...accounts.map((a) => a.name)];

  const L = week.load;
  const dm = new Intl.DateTimeFormat(i.es ? "es-CO" : "en-US", { day: "numeric", month: "short", timeZone: "UTC" });
  const label = t(`Semana del ${dm.format(dayOf(week.start))} al ${dm.format(dayOf(week.end))}`, `Week of ${dm.format(dayOf(week.start))} to ${dm.format(dayOf(week.end))}`);
  const off = week.days.filter((d) => d.off === "holiday" || d.off === "absence").length;
  const blocksN = week.blocks.filter((b) => !b.unplanned).length;
  // The bar: the blocks by family, then what is free, then the reserve at the end of the capacity.
  const total = Math.max(1, L.available, L.scheduled);
  const pct = (m: number) => `${(m / total) * 100}%`;
  const share = (m: number) => (L.scheduled ? ` · ${Math.round((m / L.scheduled) * 100)} %` : "");
  const fams = [...FAMILIES.map((f) => ({ key: f as string, f, name: i.es ? FAMILY[f].name.es : FAMILY[f].name.en, minutes: week.byFamily[f] })), ...(week.byFamily.NONE ? [{ key: "NONE", f: null, name: t("Sin familia", "No family"), minutes: week.byFamily.NONE }] : [])];

  return (
    <>
      <div className="ph">
        <div>
          <div className="crumb">{t("Mi día", "My day")} · {t("Mi semana", "My week")}</div>
          <h1>{t("Mi semana", "My week")}</h1>
          <p>{t("¿Qué merece tu tiempo esta semana para crear futuro, convertir oportunidades, cumplir compromisos y generar caja? SOLU sugiere con lo que ya sabe; tú decides qué entra y a qué hora.", "What deserves your time this week to build the future, convert opportunities, keep commitments and bring in cash? SOLU suggests from what it already knows; you decide what goes in and at what hour.")}</p>
        </div>
        <div className="grow" />
        {user.outlookConnectedAt ? (
          <form action={pushPlanToOutlook}>
            <input type="hidden" name="w" value={week.start} />
            <button type="submit" className="secondary">{t("Enviar a mi Outlook", "Send to my Outlook")}</button>
          </form>
        ) : (
          <>
            <Link className="btn secondary" href="/profile#outlook">{t("Conectar Outlook", "Connect Outlook")}</Link>
            <a className="btn secondary" href="/mi-plan/ics">{t("Descargar .ics", "Download .ics")}</a>
          </>
        )}
      </div>

      <nav className="wk-nav" aria-label={t("Cambiar de semana", "Change week")}>
        <Link className="btn sm secondary" href={`/mi-plan?w=${iso(addDays(start, -7))}`}>{t("‹ Semana anterior", "‹ Previous week")}</Link>
        <b>{label}</b>
        <Link className="btn sm secondary" href={`/mi-plan?w=${iso(addDays(start, 7))}`}>{t("Semana siguiente ›", "Next week ›")}</Link>
        {!week.isCurrent && <Link className="small" href="/mi-plan">{t("Volver a esta semana", "Back to this week")}</Link>}
        <Link className="small" href={start <= now && !week.isCurrent ? `/mi-plan/prospeccion?w=${week.start}` : "/mi-plan/prospeccion"}>{t("Lunes de prospección", "Prospecting Monday")}</Link>
        {start <= now && <Link className="small" href={`/mi-plan/cierre?w=${week.start}`}>{t("Cierre de la semana", "Closing of the week")}</Link>}
        {team.ids.length > 0 && <Link className="small" href={`/mi-plan/equipo?w=${week.start}`}>{t("Semana de mi equipo", "My team's week")}</Link>}
        <Link className="small" href="/deals?mine=1">{t("Mi camino de valor", "My value journey")}</Link>
      </nav>

      <OutlookNote code={sp.cal ?? week.outlook.error ?? undefined} t={t} />
      {sp.outlook != null && (
        <div className="note" style={{ marginBottom: 16 }}>
          {Number(sp.outlook) > 0
            ? t(`Listo: ${sp.outlook} bloques quedaron en tu calendario de Outlook.`, `Done: ${sp.outlook} blocks are now in your Outlook calendar.`)
            : t("No había bloques pendientes de enviar a Outlook.", "There were no blocks left to send to Outlook.")}
        </div>
      )}

      <section className="sum wk-sum" aria-label={t("Capacidad de la semana", "Capacity of the week")}>
        <div>
          <span className="k">{t("Capacidad disponible", "Available capacity")}</span><span className="v">{hm(L.available)}</span>
          <span className="s">{t(`${hm(L.workday)} de jornada`, `${hm(L.workday)} of working time`)}{L.fixed ? t(` − ${hm(L.fixed)} de reuniones`, ` − ${hm(L.fixed)} of meetings`) : ""}{off ? t(` · ${off === 1 ? "1 día" : `${off} días`} sin jornada (festivo o ausencia)`, ` · ${off === 1 ? "1 day" : `${off} days`} off (holiday or absence)`) : ""}</span>
        </div>
        <div>
          <span className="k">{t("Programado", "Scheduled")}</span><span className="v">{hm(L.scheduled)}</span>
          <span className="s">{blocksN === 1 ? t("1 bloque", "1 block") : t(`${blocksN} bloques`, `${blocksN} blocks`)}</span>
        </div>
        <div>
          <span className="k">{t("Reserva para urgencias", "Reserve for urgencies")}</span><span className="v">{hm(L.reserve)}</span>
          <span className="s">{week.bufferPct} % · <Link href="/profile#jornada">{t("cambiar", "change")}</Link></span>
        </div>
        <div data-tone={L.over > 0 ? "attn" : undefined}>
          <span className="k">{t("Libre", "Free")}</span><span className="v">{hm(L.free)}</span>
          <span className="s">{L.over > 0 ? t(`${hm(L.over)} por encima de la capacidad`, `${hm(L.over)} over capacity`) : L.reserveUsed > 0 ? t(`los bloques usan ${hm(L.reserveUsed)} de la reserva`, `blocks use ${hm(L.reserveUsed)} of the reserve`) : t("después de los bloques y la reserva", "after the blocks and the reserve")}</span>
        </div>
      </section>

      <section className="wk-strip" aria-labelledby="wk-strip-h">
        <h2 id="wk-strip-h">{t("¿A qué va tu semana?", "Where does your week go?")}</h2>
        <div className="wk-bar" role="img" aria-label={t(`Programado ${hm(L.scheduled)} de ${hm(L.available)} disponibles; reserva para urgencias ${hm(L.reserve)}.`, `Scheduled ${hm(L.scheduled)} of ${hm(L.available)} available; reserve for urgencies ${hm(L.reserve)}.`)}>
          {L.reserve > 0 && <i className="wk-bar-res" style={{ left: pct(L.available - L.reserve), width: pct(L.reserve) }} title={t(`Reserva para urgencias: ${hm(L.reserve)}`, `Reserve for urgencies: ${hm(L.reserve)}`)} />}
          <div className="wk-bar-segs">
            {fams.filter((x) => x.minutes > 0).map((x) => <i key={x.key} data-fam={x.key} style={{ width: pct(x.minutes) }} title={`${x.name}: ${hm(x.minutes)}`} />)}
          </div>
          {L.over > 0 && <i className="wk-bar-cap" style={{ left: pct(L.available) }} title={t(`Capacidad disponible: ${hm(L.available)}`, `Available capacity: ${hm(L.available)}`)} />}
        </div>
        <ul className="wk-legend">
          {fams.map((x) => <li key={x.key} data-fam={x.key}><i className="wk-dot" data-fam={x.key} /><FamIcon f={x.f} /> {x.name} <b className="val">{hm(x.minutes)}</b><span className="src">{x.minutes ? share(x.minutes) : ""}</span></li>)}
          {L.reserve > 0 && <li><i className="wk-dot wk-dot-res" /> {t("Reserva para urgencias", "Reserve for urgencies")} <b className="val">{hm(L.reserve)}</b></li>}
        </ul>
      </section>

      <WeekBoard week={week} lang={i.es ? "ES" : "EN"} links={links} />

      <p className="src" style={{ marginTop: 12 }}>{t(`Tu jornada (hoy ${hm(user.workdayMinutes)} por día, desde las 08:00) y tu reserva para urgencias se cambian en Mi perfil. Las reuniones de tu Outlook y los días de ausencia aprobados ya están descontados. Esto sirve para planear; no se usa para medir a nadie.`, `Your working day (now ${hm(user.workdayMinutes)} a day, from 08:00) and your reserve for urgencies are changed in My profile. Your Outlook meetings and approved days off are already taken out. This is for planning; it is not used to measure anyone.`)}</p>
    </>
  );
}
