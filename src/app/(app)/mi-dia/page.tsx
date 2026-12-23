import { healthText, myProjectWork } from "@/lib/projects";
import { db } from "@/lib/db";
import Link from "next/link";
import { FirstDay } from "@/components/FirstDay";
import { BriefButton } from "@/components/shell/DayBrief";
import { BoardBlock } from "@/components/BoardBlock";
import { buildBoard, buildBoardExtras } from "@/lib/board";
import { ValueKindSelect } from "@/components/ValueKindSelect";
import { requireUser } from "@/lib/auth";
import { makeI18n } from "@/lib/i18n";
import { daysBetween, today } from "@/lib/domain";
import { buildMiDia, type Need } from "@/lib/midia";
import { agendaFor } from "@/lib/outlook";
import { buildWeek } from "@/lib/week";
import { FAMILIES, FAMILY, hm, iso, weekStartOf, type Family } from "@/lib/week-rules";
import { dayView, mattersOf, type Matter } from "@/lib/day";
import { loadCashJourney } from "@/lib/cash-journey";
import { CashBags } from "@/components/CashBags";
import { OutlookNote } from "@/components/OutlookNote";
import { Popovers } from "@/components/Popovers";
import { defineNext, doneAndNext, logHappened, matterDelegate, matterDismiss, matterSchedule, matterSnooze, newPromise, postpone, reserveTime, scheduleMove, scheduleMoveAt } from "./actions";
import { FamIcon } from "../mi-plan/BlockDialog";
import { DayBoard } from "./DayBoard";
import { DayClose } from "./DayClose";
import { dayClose, startDayClose } from "@/lib/my-close";
import { mondayCard } from "@/lib/monday";
import { MondayHoy } from "./MondayHoy";

const Spark = ({ s = 12 }: { s?: number }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden><path fill="currentColor" d="M12 2.5c.6 4.6 2.9 6.9 7.5 7.5-4.6.6-6.9 2.9-7.5 7.5-.6-4.6-2.9-6.9-7.5-7.5 4.6-.6 6.9-2.9 7.5-7.5z" /></svg>
);
const ToneIcon = ({ tone }: { tone: Need["tone"] }) =>
  tone === "risk" ? (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden><path d="M6 1.5l4.8 8.5H1.2L6 1.5z" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M6 5v2.2" stroke="currentColor" strokeWidth="1.5" /></svg>
  ) : tone === "move" ? (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden><path d="M2 6h6.5M6 3l3 3-3 3" stroke="currentColor" strokeWidth="1.6" fill="none" /></svg>
  ) : (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden><text x="6" y="10" textAnchor="middle" fontSize="11" fontWeight="700" fill="currentColor" fontFamily="sans-serif">?</text></svg>
  );

export default async function MiDiaPage({ searchParams }: { searchParams: Promise<{ cal?: string; ok?: string; t?: string; d?: string; s?: string; p?: string; eq?: string }> }) {
  const sp = await searchParams;
  const user = await requireUser();
  const i = makeI18n(user.lang);
  const { t } = i;
  const now = today();
  // Outlook is read once for the page: «Tu día» takes today's meetings from the same answer the situations use.
  const agenda = agendaFor(user).then((a) => ({ events: a.events, error: a.error }));
  // The closing's own reads start now, beside the page's, rather than after the week is read.
  const early = startDayClose(user.id, iso(now));
  const [m, week, links, cash, board, boardX] = await Promise.all([buildMiDia(user, i), buildWeek(user, weekStartOf(now), now, { agenda }).catch((e) => { console.error("week failed", e); return null; }), db.account.findMany({ where: { ownerId: user.id, internal: false }, select: { name: true }, orderBy: { name: "asc" }, take: 300 }).then((a) => a.map((r) => r.name)), loadCashJourney(i, { ownerId: user.id, light: true }).catch((e) => { console.error("cash journey failed", e); return null; }), buildBoard(user, i, { section: sp.s, period: sp.p, team: sp.eq === "1" }).catch((e) => { console.error("board failed", e); return null; }), buildBoardExtras(user, i, { team: sp.eq === "1" }).catch((e) => { console.error("board extras failed", e); return null; })]);
  const day = week ? dayView(week) : null;
  // «Mi cierre de hoy» (document §23–§24): on a working day, at the closing hour it opens right under the greeting;
  // before that hour, and once the day is closed, it waits folded under «Tu día».
  const monday = await mondayCard(user.id, now).catch((e) => { console.error("monday card failed", e); return null; });
  const close = week && day ? await dayClose(user, week, day, (v) => i.money(v), early).catch((e) => { console.error("day close failed", e); return null; }) : null;
  const closeOnTop = !!close && close.ready && !close.closed;
  const closeBlock = close && (close.working || close.closed || day!.blocks.length > 0) ? <DayClose c={close} lang={i.es ? "ES" : "EN"} open={closeOnTop} /> : null;
  // «Tus asuntos de hoy»: seven at most, by family (document §15). The rest waits behind one click.
  const matters = mattersOf(m.allNeeds, week?.suggestions ?? [], now);
  const famName = (f: Family) => (i.es ? FAMILY[f].short.es : FAMILY[f].short.en);
  const famCount = FAMILIES.map((f) => ({ f, n: matters.top.filter((x) => x.family === f).length })).filter((x) => x.n > 0);
  const cashCases = cash ? cash.deliver.length + cash.invoice.length + cash.collect.length + cash.credit.length : 0;

  const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone: "America/Bogota" }).format(new Date()));
  const hello = hour < 12 ? t("Buenos días", "Good morning") : hour < 19 ? t("Buenas tardes", "Good afternoon") : t("Buenas noches", "Good evening");
  const first = user.name.split(" ")[0];
  const toneLabel = { risk: t("Resultado en riesgo", "Result at risk"), move: t("Necesita movimiento", "Needs a move"), clarity: t("Necesita claridad", "Needs clarity") };

  const stopId = (k: string) => `parada-${k.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
  const Card = ({ n }: { n: Need }) => (
    <article className="att">
      <div className="att-top">
        <span className={`tsig ${n.tone}`}><ToneIcon tone={n.tone} />{toneLabel[n.tone]}</span>
        <span className="due">{n.due.main}{n.due.sub && <small> · {n.due.sub}</small>}</span>
      </div>
      <div className="att-who"><b>{n.who.title}</b><span>{n.who.sub}</span></div>
      <dl className="key">
        <dt>{t("Por qué ahora", "Why now")}</dt><dd>{n.why.text}{n.why.src && <span className="src">{n.why.src}</span>}</dd>
        <dt>{t("Qué cambió", "What changed")}</dt><dd>{n.changed.text}{n.changed.src && <span className="src">{n.changed.src}</span>}</dd>
        <dt>{t("Impacto", "Impact")}</dt><dd>{n.impact.text}{n.impact.src && <span className="src">{n.impact.src}</span>}</dd>
      </dl>
      <div className="next">
        <div className="next-text">
          <div className="k">{t("Próximo movimiento", "Next move")}</div>
          <p>{n.next}</p>
          {n.schedule?.scheduledAt && (
            <span className="cal-note">{t(`En tu Outlook: ${i.dateShort(n.schedule.scheduledAt)}`, `In your Outlook: ${i.dateShort(n.schedule.scheduledAt)}`)} · {new Intl.DateTimeFormat(i.es ? "es-CO" : "en-US", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Bogota" }).format(n.schedule.scheduledAt)}</span>
          )}
        </div>
        <div className="actions">
          <Link className="btn sm" href={n.primary.href}>{n.primary.label}</Link>
          <Link className="btn secondary sm" href={n.context}>{t("Ver contexto", "See context")}</Link>
        </div>
      </div>
      <QuickActions n={n} />
    </article>
  );

  // ----- Quick actions on each card: act without leaving Mi Día -----
  const nowB = new Date(Date.now() - 5 * 3600e3); // Bogotá wall clock as UTC fields
  const todayStr = nowB.toISOString().slice(0, 10);
  const tomorrowStr = new Date(nowB.getTime() + 864e5).toISOString().slice(0, 10);
  const half = Math.ceil((nowB.getUTCHours() * 60 + nowB.getUTCMinutes() + 1) / 30) * 30;
  const nextSlot = half >= 17 * 60 || half < 8 * 60 ? "09:00" : `${String(Math.floor(half / 60)).padStart(2, "0")}:${String(half % 60).padStart(2, "0")}`;
  const slotDay = half >= 17 * 60 ? tomorrowStr : todayStr;
  const Dur = ({ v = 30 }: { v?: number }) => (
    <select name="minutes" defaultValue={String(v)} aria-label={t("Duración", "Duration")}>
      {[15, 30, 45, 60, 90, 120].map((x) => <option key={x} value={x}>{x < 60 ? `${x} min` : `${x / 60} h`.replace(".5", ",5")}</option>)}
    </select>
  );
  const QA = ({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) => (
    <details className="qa">
      <summary className="qa-btn">{label}</summary>
      <div className={`qa-pop${wide ? " wide" : ""}`}>{children}</div>
    </details>
  );

  const QuickActions = ({ n }: { n: Need }) => {
    const j = n.journey;
    if (!j && !n.promise) return null;
    return (
      <div className="qa-bar" aria-label={t("Acciones rápidas", "Quick actions")}>
        {j && j.mode !== "none" && (
          <QA label={j.mode === "wait" ? t("✓ Ya llegó", "✓ It arrived") : t("✓ Hecho", "✓ Done")} wide>
            <form action={doneAndNext.bind(null, j.dealId)} className="qa-form">
              <b>{j.mode === "wait" ? t("Llegó lo que esperabas. ¿Qué sigue?", "What you waited for arrived. What's next?") : t("Hecho. ¿Qué sigue?", "Done. What's next?")}</b>
              <label>{t("Qué pasó (opcional)", "What happened (optional)")}<input name="note" placeholder={t("Ej.: aceptó el plazo, pide descuento", "E.g.: accepted the lead time, asks for a discount")} /></label>
              <label>{t("Siguiente movimiento", "Next move")}<input name="nextMove" placeholder={t("Ej.: enviar proforma a Carlos", "E.g.: send proforma to Carlos")} /></label>
              <label>{t("o quedo esperando a…", "or I'm now waiting for…")}<input name="waitingFor" placeholder={t("Ej.: OC del cliente", "E.g.: customer PO")} /></label>
              <label>{t("Para el / hasta el", "On / until")}<input name="nextDate" type="date" defaultValue={tomorrowStr} /></label>
              <button type="submit">{t("Guardar", "Save")}</button>
            </form>
          </QA>
        )}
        {j && j.mode === "none" && (
          <QA label={t("Definir qué sigue", "Set what's next")} wide>
            <form action={defineNext.bind(null, j.dealId)} className="qa-form">
              <label>{t("Siguiente movimiento", "Next move")}<input name="nextMove" placeholder={t("Ej.: llamar a Marta y proponer visita", "E.g.: call Marta and propose a visit")} /></label>
              <label>{t("o quedo esperando a…", "or I'm waiting for…")}<input name="waitingFor" /></label>
              <label>{t("Para el / hasta el", "On / until")}<input name="nextDate" type="date" defaultValue={todayStr} /></label>
              <button type="submit">{t("Guardar", "Save")}</button>
            </form>
          </QA>
        )}
        {n.schedule && (
          <QA label={n.schedule.scheduledAt ? t("Cambiar hora", "Change time") : t("Agendar", "Schedule")}>
            <div className="qa-form">
              {user.outlookConnectedAt && !n.schedule.scheduledAt && (
                <form action={scheduleMove.bind(null, n.schedule.dealId, n.schedule.title)}>
                  <button type="submit" className="wide">{t("Primer espacio libre de hoy", "First free slot today")}</button>
                </form>
              )}
              <form action={scheduleMoveAt.bind(null, n.schedule.dealId, n.schedule.title)} className="qa-form">
                <b>{t("o a esta hora", "or at this time")}</b>
                <div className="qa-row"><input name="date" type="date" defaultValue={slotDay} required /><input name="time" type="time" defaultValue={nextSlot} step={900} required /><Dur /></div>
                <button type="submit" className="secondary">{t("Agendar a esta hora", "Schedule at this time")}</button>
                {!user.outlookConnectedAt && <span className="src">{t("Queda en tu agenda de SOLU. ", "It stays in your SOLU agenda. ")}<Link href="/profile#outlook">{t("Conecta Outlook", "Connect Outlook")}</Link>{t(" para verlo también allá.", " to see it there too.")}</span>}
              </form>
            </div>
          </QA>
        )}
        {j && j.mode !== "none" && (
          <QA label={j.mode === "wait" ? t("Extender espera", "Extend wait") : t("Posponer", "Postpone")}>
            <form action={postpone.bind(null, j.dealId)} className="qa-form">
              <div className="qa-row">
                <button type="submit" name="days" value="1" className="secondary">{t("Mañana", "Tomorrow")}</button>
                <button type="submit" name="days" value="3" className="secondary">{t("En 3 días", "In 3 days")}</button>
                <button type="submit" name="days" value="7" className="secondary">{t("1 semana", "1 week")}</button>
              </div>
              <div className="qa-row"><input name="date" type="date" defaultValue={tomorrowStr} /><button type="submit">{t("A esa fecha", "To that date")}</button></div>
            </form>
          </QA>
        )}
        {j && (
          <QA label={t("Registrar lo que pasó", "Log what happened")}>
            <form action={logHappened.bind(null, j.dealId)} className="qa-form">
              <div className="qa-row">
                <select name="type" defaultValue="CALL" aria-label={t("Tipo", "Type")}>
                  <option value="CALL">{t("Llamada", "Call")}</option>
                  <option value="EMAIL">{t("Correo", "Email")}</option>
                  <option value="MEETING">{t("Reunión", "Meeting")}</option>
                  <option value="NOTE">{t("Nota", "Note")}</option>
                </select>
              </div>
              <input name="subject" required placeholder={t("Qué pasó, en una línea", "What happened, in one line")} />
              <ValueKindSelect es={i.es} />
              <button type="submit">{t("Registrar", "Log")}</button>
            </form>
          </QA>
        )}
        {n.promise && (
          <QA label={t("Registrar nueva promesa", "Record new promise")} wide>
            <form action={newPromise.bind(null, n.promise.invoiceId)} className="qa-form">
              <label>{t("Nueva fecha de pago", "New payment date")}<input name="promisedFor" type="date" defaultValue={tomorrowStr} required /></label>
              <label>{t("Quién lo promete", "Who promises")}<input name="promisedBy" defaultValue={n.promise.promisedBy} required /></label>
              <label>{t("Fuente", "Source")}<input name="source" required placeholder={t("Ej.: llamada de hoy", "E.g.: today's call")} /></label>
              <button type="submit">{t("Guardar promesa", "Save promise")}</button>
            </form>
          </QA>
        )}
      </div>
    );
  };

  // ----- Tus asuntos de hoy: one short row each; the detail and the quick actions open under it -----
  const dueOf = (n: number | null) => (n == null ? "" : n === 0 ? t("hoy", "today") : n === 1 ? t("mañana", "tomorrow") : n > 1 ? t(`en ${n} d`, `in ${n} d`) : n === -1 ? t("desde ayer", "since yesterday") : t(`hace ${-n} d`, `${-n} d ago`));
  const FamChip = ({ f, none }: { f: Family; none?: boolean }) => <span className="mat-fam" data-fam={none ? "NONE" : f}><FamIcon f={none ? null : f} />{none ? t("Sin familia", "No family") : famName(f)}</span>;
  const MatterRow = ({ x }: { x: Matter }) => {
    if (x.kind === "need") {
      const n = x.need;
      return (
        <li className="mat" data-fam={n.family} id={stopId(n.key)}>
          <details className="mat-d">
            <summary>
              <FamChip f={n.family} />
              <span className={`tsig ${n.tone}`}><ToneIcon tone={n.tone} />{toneLabel[n.tone]}</span>
              <span className="mat-t"><b>{n.who.title}</b><span>{n.next}</span></span>
              <span className="due">{n.due.main}</span>
              <Link className="btn sm" href={n.primary.href}>{n.primary.label}</Link>
            </summary>
            <Card n={n} />
          </details>
        </li>
      );
    }
    const s = x.s;
    return (
      <li className="mat" data-fam={s.none ? "NONE" : s.family}>
        <details className="mat-d">
          <summary>
            <FamChip f={s.family} none={s.none} />
            {s.tone === "risk" ? <span className="tsig risk"><ToneIcon tone="risk" />{t("En riesgo", "At risk")}</span> : s.tone === "attn" ? <span className="tsig move"><ToneIcon tone="move" />{t("Por cuidar", "Needs care")}</span> : null}
            <span className="mat-t"><b>{s.title}</b><span>{s.detail}</span></span>
            <span className="due">{dueOf(s.in)}</span>
            <Link className="btn sm" href={s.href}>{t("Resolver ahora", "Solve now")}</Link>
          </summary>
          <div className="mat-b">
            <p>{s.detail}</p>
            {(s.code || s.from) && <p className="src">{[s.code, s.from ? t(`Te la pasó ${s.from}`, `From ${s.from}`) : ""].filter(Boolean).join(" · ")}</p>}
            <div className="qa-bar" aria-label={t("Acciones rápidas", "Quick actions")}>
              <form action={matterSchedule.bind(null, s.key)}><button type="submit" className="qa-btn">{t(`Agendar ${hm(s.minutes)}`, `Schedule ${hm(s.minutes)}`)}</button></form>
              <QA label={t("Posponer", "Postpone")}>
                <form action={matterSnooze.bind(null, s.key, s.tone)} className="qa-form">
                  <div className="qa-row">
                    <button type="submit" name="days" value="1" className="secondary">{t("Mañana", "Tomorrow")}</button>
                    <button type="submit" name="days" value="3" className="secondary">{t("En 3 días", "In 3 days")}</button>
                    <button type="submit" name="days" value="7" className="secondary">{t("1 semana", "1 week")}</button>
                  </div>
                  <div className="qa-row"><input name="until" type="date" defaultValue={tomorrowStr} aria-label={t("Vuelve a aparecer el", "It comes back on")} /><button type="submit">{t("Hasta esa fecha", "Until that date")}</button></div>
                </form>
              </QA>
              {(week?.people.length ?? 0) > 0 && (
                <QA label={t("Delegar", "Delegate")}>
                  <form action={matterDelegate.bind(null, s.key)} className="qa-form">
                    <label>{t("Pasársela a", "Hand it to")}<select name="to" required defaultValue=""><option value="" disabled>{t("Elige una persona", "Choose a person")}</option>{week!.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
                    <button type="submit">{t("Pasar", "Hand over")}</button>
                  </form>
                </QA>
              )}
              <form action={matterDismiss.bind(null, s.key, s.tone)}><button type="submit" className="qa-btn">{t("No requiere acción", "No action needed")}</button></form>
            </div>
          </div>
        </details>
      </li>
    );
  };

  const okAttn = new Set(["sin-dato", "sin-fecha", "asunto-sin-espacio", "asunto-ya-no", "asunto-sin-persona"]);
  const okMsg: Record<string, string> = {
    agendado: t(`Listo: quedó agendado a las ${sp.t ?? ""}.`, `Done: scheduled at ${sp.t ?? ""}.`),
    reservado: t(`Listo: reservaste tiempo a las ${sp.t ?? ""}.`, `Done: time reserved at ${sp.t ?? ""}.`),
    "asunto-hoy": t(`Listo: quedó en tu día de hoy a las ${sp.t ?? ""}. Lo ves abajo, en «Tu día».`, `Done: it is in your day today at ${sp.t ?? ""}. You can see it below, under "Your day".`),
    "asunto-agendado": t(`Hoy ya no quedaba un espacio libre: quedó agendado el ${sp.d && /^\d{4}-\d{2}-\d{2}$/.test(sp.d) ? i.dateShort(new Date(`${sp.d}T00:00:00Z`)) : ""} a las ${sp.t ?? ""}.`, `Today had no free gap left: it is scheduled for ${sp.d && /^\d{4}-\d{2}-\d{2}$/.test(sp.d) ? i.dateShort(new Date(`${sp.d}T00:00:00Z`)) : ""} at ${sp.t ?? ""}.`),
    "asunto-sin-espacio": t("No encontré un espacio libre esta semana ni la próxima. Ábrelo en «Mi semana» y elige tú la hora.", "I found no free gap this week or the next. Open it in \"My week\" and choose the hour yourself."),
    "asunto-ya-no": t("Ese asunto ya no está: algo cambió desde que abriste la pantalla.", "That matter is gone: something changed since you opened the screen."),
    "asunto-pospuesto": t(`Pospuesto: vuelve a aparecer el ${sp.d && /^\d{4}-\d{2}-\d{2}$/.test(sp.d) ? i.dateShort(new Date(`${sp.d}T00:00:00Z`)) : ""}.`, `Postponed: it comes back on ${sp.d && /^\d{4}-\d{2}-\d{2}$/.test(sp.d) ? i.dateShort(new Date(`${sp.d}T00:00:00Z`)) : ""}.`),
    "asunto-sin-accion": t("Anotado: no requiere acción. Si el asunto se vuelve más serio, SOLU lo trae de vuelta.", "Noted: no action needed. If the matter becomes more serious, SOLU brings it back."),
    "asunto-delegado": t("Listo: quedó delegado. Vuelve a tu lista si su pendiente se cierra y el asunto sigue abierto.", "Done: delegated. It returns to your list if their to-do is closed and the matter is still open."),
    "asunto-sin-persona": t("Elige a quién se lo pasas.", "Choose who you hand it to."),
    hecho: t("Listo: quedó registrado como hecho.", "Done: logged as done."),
    siguiente: t("Listo: la Necesidad ya tiene su siguiente movimiento.", "Done: the Need has its next move."),
    espera: t("Listo: quedó como espera con control; SOLU te avisa en la fecha.", "Done: it's a controlled wait; SOLU will remind you on the date."),
    pospuesto: t(`Listo: pospuesto para el ${sp.d ? i.dateShort(new Date(`${sp.d}T00:00:00Z`)) : ""}.`, `Done: postponed to ${sp.d ? i.dateShort(new Date(`${sp.d}T00:00:00Z`)) : ""}.`),
    registrado: t("Listo: quedó registrado en la Necesidad.", "Done: logged on the Need."),
    promesa: t("Listo: nueva promesa registrada; SOLU la vigila.", "Done: new promise recorded; SOLU watches it."),
    "sin-dato": t("Escribe el siguiente movimiento o lo que esperas.", "Write the next move or what you're waiting for."),
    "sin-fecha": t("Elige una fecha.", "Pick a date."),
  };

  // Minimal 21-day timeline for "Futuro".
  const pos = (d: Date) => Math.min(100, Math.max(0, (daysBetween(m.now, d) / 21) * 100));
  const firstWindow = m.future.find((f) => f.window);
  // Proyectos y notas: what my projects ask of me today (asks and mentions always; dates and delays unless I switched them off).
  const [pw, pjPrefs] = await Promise.all([myProjectWork(user.id, m.now), db.user.findUnique({ where: { id: user.id }, select: { projectAlerts: true, projectAsks: true } })]);
  const pjDates = pjPrefs?.projectAlerts === false ? [] : [...pw.overdueDates, ...pw.tomorrow.filter((d) => !pw.overdueDates.includes(d))];
  const pjItems = pjPrefs?.projectAlerts === false ? [] : pw.overdueItems;
  const pjLed = pjPrefs?.projectAlerts === false ? pw.ledTrouble.filter((x) => x.h.key === "quiet") : pw.ledTrouble;
  const pjAsks = pjPrefs?.projectAsks === false ? [] : pw.asks;
  const pjCount = pjDates.length + pjItems.length + pjLed.length + pjAsks.length + pw.mentions.length;

  return (
    <div className="midia">
      {user.guideOn !== false && <FirstDay lang={user.lang} name={first} />}
      <section className="greet">
        <div className="grow">
          <h1>{hello}, {first}.</h1>
          <p>
            {matters.top.length === 0 ? (
              t("Nada requiere tu criterio hoy. ", "Nothing needs your judgment today. ")
            ) : (
              <>{t("Hoy tienes ", "Today you have ")}<b>{matters.top.length} {matters.top.length === 1 ? t("asunto", "matter") : t("asuntos", "matters")}</b>{t(" donde tu intervención puede cambiar un resultado. ", " where your move can change a result. ")}</>
            )}
            <b>{m.controlledCount} {m.controlledCount === 1 ? t("Necesidad", "Need") : t("Necesidades", "Needs")}</b>
            {m.controlledCount === 1 ? t(" está avanzando o esperando con control.", " is moving or waiting under control.") : t(" están avanzando o esperando con control.", " are moving or waiting under control.")}
          </p>
        </div>
        <BriefButton lang={user.lang} />
        <div className="agenda-line">
          {m.agenda.connected ? (
            m.agenda.error ? (
              <Link href="/profile#outlook" className="warn">{t("Outlook no respondió · revisar conexión", "Outlook didn't respond · check connection")}</Link>
            ) : (
              <>
                <span>{t("Outlook hoy", "Outlook today")}: <b>{m.agenda.todayCount}</b> {m.agenda.todayCount === 1 ? t("reunión", "meeting") : t("reuniones", "meetings")}</span>
                {m.agenda.next && <span className="muted"> · {t("próxima", "next")} {m.agenda.next.time} {m.agenda.next.subject}</span>}
              </>
            )
          ) : (
            <Link href="/profile#outlook">{t("Conectar mi calendario de Outlook", "Connect my Outlook calendar")}</Link>
          )}
        </div>
      </section>

      <OutlookNote code={sp.cal} t={t} />
      {sp.ok && okMsg[sp.ok] && <div className={`note${okAttn.has(sp.ok) ? " attn" : " okn"}`} role="status">{okMsg[sp.ok]}</div>}
      <Popovers />

      {monday && <MondayHoy card={monday} lang={i.es ? "ES" : "EN"} />}

      {closeOnTop && closeBlock}

      {/* 1 · TUS ASUNTOS DE HOY: seven at most, by family */}
      <section className="mblock" data-zone="act" aria-labelledby="h-need" id="asuntos">
        <div className="bhead">
          <b id="h-need">{t("TUS ASUNTOS DE HOY", "YOUR MATTERS TODAY")}</b>
          <span>{famCount.length ? famCount.map((x) => `${famName(x.f)} ${x.n}`).join(" · ") : t("lo que merece tu atención hoy, por familia de trabajo", "what deserves your attention today, by family of work")}</span>
          <span className="grow" />
          <Link href="/mi-plan" className="small">{t("Ver todo lo que SOLU sugiere", "See everything SOLU suggests")}</Link>
        </div>
        {matters.top.length === 0 ? (
          <div className="att calm"><b>{t("Nada requiere tu criterio hoy", "Nothing needs your judgment today")}</b><span>{t("Buen momento para mover el futuro: lo que actúes antes sale más barato que reaccionar después.", "Good time to move the future: acting early costs less than reacting later.")}</span></div>
        ) : (
          <ol className="mat-l">{matters.top.map((x) => <MatterRow key={x.key} x={x} />)}</ol>
        )}
        {matters.rest.length > 0 && (
          <details className="more">
            <summary>{matters.rest.length === 1 ? t("1 asunto más, de menor consecuencia", "1 more matter, lower consequence") : t(`${matters.rest.length} asuntos más, de menor consecuencia`, `${matters.rest.length} more matters, lower consequence`)}</summary>
            <ol className="mat-l">{matters.rest.map((x) => <MatterRow key={x.key} x={x} />)}</ol>
          </details>
        )}
      </section>

      {/* 2 · TU DÍA: today's hours, under the matters (document §16) */}
      {day ? <DayBoard day={day} lang={i.es ? "ES" : "EN"} links={[...m.openDeals.map((d) => d.label), ...links]} outlook={{ connected: m.agenda.connected, error: m.agenda.error }} /> : <p className="note attn">{t("No pude leer tu día en este momento. Recarga la página; tus bloques están en «Mi semana».", "I could not read your day right now. Reload the page; your blocks are in \"My week\".")}</p>}

      {!closeOnTop && closeBlock}

      {board && <BoardBlock b={board} x={boardX} i={i} />}

      {cash && cashCases > 0 && (
        <section className="mblock" data-zone="flow" aria-labelledby="h-cash" style={{ marginBottom: 16 }}>
          <div className="bhead"><b id="h-cash">{t("DINERO QUE DEBO MOVER", "MONEY I NEED TO MOVE")}</b><span>{t("de mercancía lista a dinero conciliado · primero lo que necesita un movimiento, luego lo de más valor", "from ready goods to reconciled cash · first what needs a move, then the highest value")}</span><span className="grow" /><Link className="small" href="/comercial/dinero?scope=mine">{t("Abrir", "Open")}</Link></div>
          <CashBags j={cash} i={i} compact />
        </section>
      )}

      {pjCount > 0 && (
        <section className="mblock" data-zone="plan" aria-labelledby="h-pj" id="proyectos" style={{ marginBottom: 16 }}>
          <div className="bhead"><b id="h-pj">{t("MIS PROYECTOS", "MY PROJECTS")}</b><span>{t("lo que tus proyectos te piden hoy", "what your projects ask of you today")}</span><span className="grow" /><Link className="small" href="/proyectos#mi-trabajo">{t("Abrir", "Open")}</Link></div>
          <ul className="pj-mi">
            {pjAsks.map((n) => <li key={n.id}><span className="sig attn">{t("Te piden avance", "Progress asked")}</span><Link href={`/proyectos/${n.project.id}#avance`}>{n.item?.title ?? n.date?.title}</Link><span className="src">{n.fromName} · {n.project.title}</span></li>)}
            {pw.mentions.map((x) => <li key={x.id}><span className="sig attn">{t("Te mencionaron", "Mentioned")}</span><Link href={`/proyectos/${x.projectId}#c-${x.postId}`}>{x.post.body.slice(0, 90)}{x.post.body.length > 90 ? "…" : ""}</Link><span className="src">{x.byName} · {x.post.project.title}</span></li>)}
            {pjDates.map((d) => <li key={d.id}><span className={`sig ${d.day < m.now ? "attn" : "info"}`}>{d.day < m.now ? t("Fecha que ya pasó", "Date already past") : d.day.getTime() === m.now.getTime() ? t("Hoy", "Today") : t("Mañana", "Tomorrow")}</span><Link href={`/proyectos/${d.project.id}#fechas`}>{d.title}</Link><span className="src">{d.time ? `${d.time} · ` : ""}{d.project.title}</span></li>)}
            {pjItems.map((x) => <li key={x.id}><span className="sig attn">{t("Tarea atrasada", "Task overdue")}</span><Link href={`/proyectos/${x.project.id}#tareas`}>{x.title}</Link><span className="src">{x.project.title}</span></li>)}
            {pjLed.map(({ p, h }) => <li key={p.id}><span className={`sig ${h.tone}`}>{healthText(h, t)}</span><Link href={`/proyectos/${p.id}#reloj`}>{p.title}</Link><span className="src">{t("proyecto que llevas", "a project you lead")}</span></li>)}
          </ul>
        </section>
      )}

      <div className="cols">
        <div className="col">
          {/* 20 % — FUTURO */}
          <section className="mblock" data-zone="flow" aria-labelledby="h-fut">
            <div className="bhead"><b id="h-fut">{t("FUTURO QUE VALE LA PENA MOVER", "FUTURE WORTH MOVING")}</b><span>{t("actuar antes mejora el resultado", "acting early improves the result")}</span></div>
            {m.future.length === 0 ? (
              <p className="quiet-p">{t("No hay ventanas que se cierren en las próximas 3 semanas.", "No windows closing in the next 3 weeks.")}</p>
            ) : (
              <>
                <div className="ftl" aria-hidden>
                  <div className="axis" />
                  {firstWindow && <div className="win" style={{ left: 0, width: `${pos(firstWindow.at)}%` }} />}
                  <div className="now" />
                  {m.future.map((f, k) => <div key={f.key} className="mk" style={{ left: `${pos(f.at)}%` }}>{k + 1}</div>)}
                  <span className="tick" style={{ left: 0, transform: "none" }}>{t("Hoy", "Today")} {i.day(m.now)}</span>
                  <span className="tick" style={{ left: "33.3%" }}>+7 d</span>
                  <span className="tick" style={{ left: "66.7%" }}>+14 d</span>
                  <span className="tick" style={{ left: "100%", transform: "translateX(-100%)" }}>+21 d</span>
                </div>
                <div className="fut">
                  {m.future.map((f, k) => (
                    <div className="fitem" key={f.key}>
                      <span className="num">{k + 1}</span>
                      <div>
                        <b>{f.title}</b>
                        <p>{f.text}</p>
                        <div className="fmeta">
                          <span className={`chip${f.window ? " win" : ""}`}>{f.chip}</span>
                          <span className="grow" />
                          <QA label={t("Reservar tiempo", "Reserve time")}>
                            <form action={reserveTime} className="qa-form">
                              <input type="hidden" name="title" value={`${f.link.label}: ${f.title}`} />
                              {f.link.href.startsWith("/deals/") && <input type="hidden" name="dealId" value={f.link.href.slice(7)} />}
                              <b>{f.link.label}</b>
                              <div className="qa-row"><input name="date" type="date" defaultValue={slotDay} required /><input name="time" type="time" defaultValue={nextSlot} step={900} required /><Dur /></div>
                              <button type="submit">{t("Reservar", "Reserve")}</button>
                            </form>
                          </QA>
                          <Link className="flink" href={f.link.href}>{f.link.label}</Link>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>

        </div>

        <div className="col">
          {/* ESPERANDO CON CONTROL */}
          <section className="mblock" data-zone="calm" aria-labelledby="h-wait">
            <div className="bhead"><b id="h-wait">{t("ESPERANDO CON CONTROL", "WAITING UNDER CONTROL")}</b><span>{t("SOLU vigila; no necesitas hacer nada", "SOLU watches; nothing for you to do")}</span></div>
            {m.waits.length > 0 ? (
              <details className="waits">
                <summary>
                  <span className="ok-dot" aria-hidden />
                  <span className="t">
                    <b>{t(`${m.waits.length} ${m.waits.length === 1 ? "espera vigilada" : "esperas vigiladas"} · ninguna vencida`, `${m.waits.length} watched wait(s) · none overdue`)}</b>
                    <span>{t(`Próxima revisión: ${i.dateShort(m.waits[0].until)}`, `Next check: ${i.dateShort(m.waits[0].until)}`)}</span>
                  </span>
                  <svg className="chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden><path d="M6 9l6 6 6-6" /></svg>
                </summary>
                <div className="wait">
                  {m.waits.map((w) => (
                    <Link className="wrow" key={w.key} href={w.href}>
                      <span><b>{w.what}</b> · {w.from}</span>
                      <span className="until">{i.dateShort(w.until)}</span>
                      <span className="trig">{w.trigger}</span>
                    </Link>
                  ))}
                </div>
              </details>
            ) : (
              <p className="quiet-p">{t("Nada está esperando a un tercero.", "Nothing is waiting on a third party.")}</p>
            )}
            {m.normal > 0 && <div className="quiet"><span className="hollow" aria-hidden />{m.normal === 1 ? t("1 Necesidad avanza normal y no requiere nada.", "1 Need is moving normally and needs nothing.") : t(`${m.normal} Necesidades avanzan normal y no requieren nada.`, `${m.normal} Needs are moving normally and need nothing.`)}</div>}
          </section>

          {/* SEÑALES */}
          {m.signals.length > 0 && (
            <section className="mblock" data-zone="plan" aria-labelledby="h-sig">
              <div className="bhead"><b id="h-sig">{t("SEÑALES", "SIGNALS")}</b><span>{t("pueden cambiar cómo negocias", "may change how you negotiate")}</span></div>
              <div className="sigl">
                {m.signals.map((s) => (
                  <div className="srow" key={s.key}>
                    <b>{s.inferred && <span className="infer"><Spark /> </span>}{s.href ? <Link href={s.href}>{s.title}</Link> : s.title}</b>
                    <p>{s.text}</p>
                    <span className="src">{s.src}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
