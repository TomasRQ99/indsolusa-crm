import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { addDays, today } from "@/lib/domain";
import { makeI18n } from "@/lib/i18n";
import { buildWeek } from "@/lib/week";
import { goalFacts, mondayView } from "@/lib/monday";
import { mondayLeaders, mondayScope, myMondayRow } from "@/lib/monday-team";
import { OWN_ROW, seenBy, SESSION_TITLE } from "@/lib/monday-rules";
import { dayOf, iso, parseWeek, weekStartOf } from "@/lib/week-rules";
import { OutlookNote } from "@/components/OutlookNote";
import { MondayBoard } from "./MondayBoard";
import { MondayPerson } from "./MondayPerson";
import { LeaderReportNote } from "../informe-equipo/LeaderReportNote";

// LUNES DE PROSPECCIÓN (owner, 2026-12-22): the person's weekly commitment to prospect and plan the week, the session
// of that week, four short lists to look at and the objectives of the week. It lives inside Mi semana: the commitment
// is one of its repeating blocks and the session is that week's block. Everything on this page is the person's own.
export default async function LunesProspeccionPage({ searchParams }: { searchParams: Promise<{ w?: string; cal?: string }> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const i = makeI18n(user.lang);
  const { t } = i;
  const now = today();
  const start = parseWeek(sp.w, now);
  // Objectives are set for the week in course: a week that has not started has nothing to show yet.
  if (start > weekStartOf(now)) redirect("/mi-plan/prospeccion");
  const week = await buildWeek(user, start, now);
  // what is on record for the week is read once: the session and the person's own row share it
  const facts = goalFacts(user.id, start);
  const [view, row, leaders, scope, deals, accounts, pos] = await Promise.all([
    mondayView(user, week, now, facts),
    // the person's own row, read by the same function that draws it for their leader
    myMondayRow(user.id, start, now, facts), mondayLeaders(user.id), mondayScope(user),
    db.deal.findMany({ where: { ownerId: user.id, internal: false, stage: { not: "LOST" }, resultAchievedAt: null, code: { not: null } }, select: { code: true, title: true, account: { select: { name: true } } }, orderBy: { updatedAt: "desc" }, take: 120 }),
    db.account.findMany({ where: { ownerId: user.id, internal: false }, select: { name: true }, orderBy: { name: "asc" }, take: 300 }),
    db.supplierPO.findMany({ where: { cancelledAt: null, deal: { ownerId: user.id } }, select: { supplier: { select: { name: true } } }, distinct: ["supplierId"], take: 150 }),
  ]);
  const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
  const links = [...new Set([...deals.map((d) => `${d.code} · ${d.account.name} · ${cut(d.title, 60)}`), ...accounts.map((a) => a.name), ...pos.map((p) => p.supplier.name)])];

  const dm = new Intl.DateTimeFormat(i.es ? "es-CO" : "en-US", { day: "numeric", month: "short", timeZone: "UTC" });
  const label = t(`Semana del ${dm.format(dayOf(week.start))} al ${dm.format(dayOf(week.end))}`, `Week of ${dm.format(dayOf(week.start))} to ${dm.format(dayOf(week.end))}`);
  const name = i.es ? SESSION_TITLE.es : SESSION_TITLE.en;

  return (
    <>
      <div className="ph">
        <div>
          <div className="crumb"><Link href="/mi-dia">{t("Mi día", "My day")}</Link> · <Link href={`/mi-plan?w=${week.start}`}>{t("Mi semana", "My week")}</Link></div>
          <h1>{name}</h1>
          <p>{t("Un rato cada lunes para mirar hacia adelante: prospectos por explorar, clientes y proveedores que conviene retomar, correos que esperan respuesta y los objetivos de tu semana. Tú decides cuánto tiempo le das; SOLU solo propone con lo que ya tiene registrado.", "Some time every Monday to look ahead: prospects to explore, customers and suppliers worth picking up again, emails waiting for an answer and the objectives of your week. You decide how much time you give it; SOLU only proposes from what it already has on record.")}</p>
        </div>
      </div>

      <nav className="wk-nav" aria-label={t("Cambiar de semana", "Change week")}>
        <Link className="btn sm secondary" href={`/mi-plan/prospeccion?w=${iso(addDays(start, -7))}`}>{t("‹ Semana anterior", "‹ Previous week")}</Link>
        <b>{label}</b>
        {!week.isCurrent && <Link className="btn sm secondary" href={`/mi-plan/prospeccion?w=${iso(addDays(start, 7))}`}>{t("Semana siguiente ›", "Next week ›")}</Link>}
        {!week.isCurrent && <Link className="small" href="/mi-plan/prospeccion">{t("Volver a esta semana", "Back to this week")}</Link>}
        <Link className="small" href={`/mi-plan?w=${week.start}`}>{t("Volver a Mi semana", "Back to My week")}</Link>
        <Link className="small" href={`/mi-plan/cierre?w=${week.start}`}>{t("Cierre de la semana", "Closing of the week")}</Link>
        {scope.ids.length > 0 && <Link className="small" href={`/mi-plan/prospeccion/equipo${week.isCurrent ? "" : `?w=${week.start}`}`}>{t("Lunes de mi equipo", "My team's Monday")}</Link>}
      </nav>

      <OutlookNote code={sp.cal ?? undefined} t={t} />

      <MondayBoard view={view} lang={i.es ? "ES" : "EN"} links={links} />

      {row && (
        <section className="card mblock lt-own" id="lo-que-ven" aria-labelledby="h-loqueven">
          <div className="bhead">
            <b id="h-loqueven">{t("LO QUE VEN DE TI", "WHAT IS SEEN OF YOU")}</b>
            <span>{t("tu líder, Dirección Comercial y Gerencia", "your leader, the Commercial Director and Management")}</span>
          </div>
          <p className="lt-own-p">{i.es ? OWN_ROW.es : OWN_ROW.en} <span data-seen-by>{seenBy(leaders, i.es)}</span></p>
          <LeaderReportNote userId={user.id} week={week.start} es={i.es} about="monday" className="lt-own-p" />
          <ul className="lt-list"><MondayPerson p={row} es={i.es} own /></ul>
        </section>
      )}
    </>
  );
}
