"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import type { GoalRow, KeptLine, MondayView, SessionLine } from "@/lib/monday";
import { clock, hm, QUIET_CUSTOMER_DAYS, QUIET_SHOWN } from "@/lib/week-rules";
import { commitText, GOAL, GOAL_KINDS, isGoalKind, LIST, LISTS, listOf, MONDAY, progressText, RESULT, WHO_SEES, type GoalKind, type ListKey } from "@/lib/monday-rules";
import { DURATIONS, Tick } from "../BlockDialog";
import {
  addGoal, attendReply, bumpGoal, closeBlock, dismissProspect, editGoal, lineGoal, markSuggestion, passProspect, pauseCommitment, removeGoal, reopenBlock, resumeCommitment,
  saveCommitment, scheduleSuggestion, startSession, stopTimer, unmarkSuggestion, type Done,
} from "../actions";

// LUNES DE PROSPECCIÓN, the part the person works with: their commitment (how long, from what hour), this week's
// session with its timer, four short lists with the reason of each line, and the objectives of the week. Nothing
// here opens a window: every form is a few boxes in the page, so nothing is lost with a stray key.

type Open = { key: string; what: "snooze" | "pass" } | null;

export function MondayBoard({ view, lang, links }: { view: MondayView; lang: "ES" | "EN"; links: string[] }) {
  const es = lang === "ES";
  const t = (a: string, b: string) => (es ? a : b);
  const tx = (x: { es: string; en: string }) => (es ? x.es : x.en);
  const asDate = (s: string) => new Date(`${s}T00:00:00Z`);
  const dayLong = new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });
  const dm = new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { day: "numeric", month: "short", timeZone: "UTC" });
  const day = (s: string | null) => (s ? dayLong.format(asDate(s)) : "");

  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [more, setMore] = useState<Partial<Record<ListKey, boolean>>>({});
  const [editCommit, setEditCommit] = useState(false);
  const [finish, setFinish] = useState(false);
  const [editGoalId, setEditGoalId] = useState<string | null>(null);
  const [newGoal, setNewGoal] = useState(false);
  const [kind, setKind] = useState<GoalKind>("QUIET_CUSTOMERS");
  const [target, setTarget] = useState("3");

  useEffect(() => { if (!msg) return; const id = setTimeout(() => setMsg(null), 8000); return () => clearTimeout(id); }, [msg]);

  const calNote = (code?: string) => (code ? t(" Tu Outlook no se pudo actualizar; el bloque quedó guardado en SOLU.", " Your Outlook could not be updated; the block is saved in SOLU.") : "");
  const run = (fn: () => Promise<Done>, then?: (r: Done) => void) => {
    start(async () => {
      try {
        const r = await fn();
        if (r.msg) setMsg({ text: r.msg + calNote(r.cal), ok: r.ok });
        then?.(r);
      } catch {
        setMsg({ text: t("No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.", "It could not be saved. Check your connection and try again."), ok: false });
      }
    });
  };

  const C = view.commit, S = view.session, b = S.block;
  const cur = view.isCurrent;
  const nextMonday = (() => { const d = asDate(view.week); d.setUTCDate(d.getUTCDate() + 7); return d.toISOString().slice(0, 10); })();
  const durations = [...new Set([...DURATIONS, C.minutes])].sort((x, y) => x - y);

  // ---------- The commitment ----------
  const commitForm = (first: boolean) => (
    <form className="lp-form" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); run(() => saveCommitment({ minutes: String(f.get("minutes") ?? ""), time: String(f.get("time") ?? "") }), (r) => { if (r.ok) setEditCommit(false); }); }}>
      <label>{t("Cuánto tiempo, cada lunes", "How long, every Monday")}
        <select name="minutes" defaultValue={first ? MONDAY.suggestMinutes : C.minutes}>{durations.map((m) => <option key={m} value={m}>{hm(m)}</option>)}</select>
      </label>
      <label>{t("Desde qué hora", "From what hour")}
        <input type="time" name="time" step={900} defaultValue={clock(first ? MONDAY.suggestStart : C.startMin)} required />
      </label>
      <div className="lp-form-a">
        <button type="submit" disabled={pending}>{first ? t("Guardar mi compromiso", "Save my commitment") : t("Guardar el cambio", "Save the change")}</button>
        {!first && <button type="button" className="secondary" onClick={() => setEditCommit(false)}>{t("Cancelar", "Cancel")}</button>}
      </div>
    </form>
  );

  const commitBox = !cur ? (
    <p className="small">{C.state === "on" ? t(`Esa semana tu compromiso era: ${commitText(C.minutes, C.startMin, true).toLowerCase()}.`, `That week your commitment was: ${commitText(C.minutes, C.startMin, false).toLowerCase()}.`) : t("Esa semana no tenías un compromiso en marcha.", "That week you had no commitment under way.")}</p>
  ) : C.state === "on" ? (
    <>
      <p className="lp-commit-t"><b>{commitText(C.minutes, C.startMin, es)}.</b></p>
      {!editCommit ? (
        <div className="lp-acts">
          <button type="button" className="sm secondary" onClick={() => setEditCommit(true)}>{t("Cambiar", "Change")}</button>
          <button type="button" className="sm secondary" disabled={pending} onClick={() => run(() => pauseCommitment())}>{t("Pausar", "Pause")}</button>
        </div>
      ) : commitForm(false)}
      <p className="src">{t("Un cambio vale desde esta semana; las semanas anteriores quedan como estaban. Si el lunes es festivo o estás de ausencia, la sesión pasa al siguiente día hábil de esa semana.", "A change applies from this week; the weeks before stay as they were. When Monday is a holiday or you are away, the session moves to the next working day of that week.")}</p>
    </>
  ) : C.state === "paused" ? (
    <>
      <p className="lp-commit-t">{t(`En pausa${C.pausedOn ? ` desde el ${day(C.pausedOn)}` : ""}. Era: ${commitText(C.minutes, C.startMin, true).toLowerCase()}.`, `Paused${C.pausedOn ? ` since ${day(C.pausedOn)}` : ""}. It was: ${commitText(C.minutes, C.startMin, false).toLowerCase()}.`)}</p>
      {!editCommit ? (
        <div className="lp-acts">
          <button type="button" className="sm" disabled={pending} onClick={() => run(() => resumeCommitment())}>{t("Reanudar", "Resume")}</button>
          <button type="button" className="sm secondary" onClick={() => setEditCommit(true)}>{t("Reanudar con otro tiempo", "Resume with another time")}</button>
        </div>
      ) : commitForm(false)}
    </>
  ) : (
    <>
      <p className="lp-commit-t">{t("Aún no has definido tu compromiso.", "You have not set your commitment yet.")}</p>
      <p className="small">{t(`SOLU te sugiere ${hm(MONDAY.suggestMinutes)} cada lunes desde las ${clock(MONDAY.suggestStart)}. Es solo una sugerencia: tú decides cuánto, y nada queda activo hasta que lo guardes.`, `SOLU suggests ${hm(MONDAY.suggestMinutes)} every Monday from ${clock(MONDAY.suggestStart)}. It is only a suggestion: you decide how much, and nothing is active until you save it.`)}</p>
      {commitForm(true)}
    </>
  );

  // ---------- This week's session ----------
  const when = b ? `${day(b.day)}${b.start == null ? "" : t(` a las ${clock(b.start)}`, ` at ${clock(b.start)}`)}` : day(S.day);
  const moved = S.moved === "holiday" ? t(" El lunes es festivo, así que pasa al siguiente día hábil.", " Monday is a holiday, so it moves to the next working day.") : S.moved === "absence" ? t(" El lunes tienes ausencia aprobada, así que pasa a tu siguiente día hábil.", " You are away on Monday (approved), so it moves to your next working day.") : "";
  const realOf = (m: number) => (m > 0 ? t(`${hm(m)} de tiempo real`, `${hm(m)} of real time`) : t("sin tiempo real anotado", "no real time noted"));
  const finishForm = b && finish ? (
    <form className="wk-inline" onSubmit={(e) => { e.preventDefault(); const worked = String(new FormData(e.currentTarget).get("worked") ?? "").trim(); run(() => closeBlock(b.id, { result: "DONE", worked: worked || undefined }), (r) => { if (r.ok) setFinish(false); }); }}>
      <label>{b.timerAt ? t("Tiempo real (vacío = lo que midió el cronómetro)", "Real time (empty = what the timer measured)") : b.real > 0 ? t("Más tiempo real por anotar (opcional)", "More real time to note (optional)") : t("¿Cuánto tiempo le dedicaste? (opcional)", "How long did you give it? (optional)")}
        <input name="worked" placeholder={t("45 min, 1:15 o 1 h 30", "45 min, 1:15 or 1 h 30")} maxLength={40} />
      </label>
      <button type="submit" className="sm" disabled={pending}>{t("Cerrar la sesión", "Close the session")}</button>
      <button type="button" className="sm secondary" onClick={() => setFinish(false)}>{t("Cancelar", "Cancel")}</button>
    </form>
  ) : null;

  const sessionBox = (() => {
    if (!cur) {
      if (b && S.held) return <p className="note okn" role="status">{t(`Sesión hecha el ${day(b.day)}: ${realOf(b.real)}, de ${hm(b.minutes)} comprometidos.`, `Session held on ${day(b.day)}: ${realOf(b.real)}, of ${hm(b.minutes)} committed.`)}</p>;
      if (C.state === "on" || b) return <p className="note" role="status">{t(`Esa semana tenías ${hm(S.minutes ?? C.minutes)} comprometidos y no quedó una sesión registrada.`, `That week you had ${hm(S.minutes ?? C.minutes)} committed and no session was recorded.`)}</p>;
      return null;
    }
    if (b?.done) return (
      <div className="lp-ses" data-state="done">
        <p className="note okn" role="status">{S.held ? t(`Sesión de esta semana hecha: ${realOf(b.real)}, de ${hm(b.minutes)} comprometidos.`, `This week's session is done: ${realOf(b.real)}, of ${hm(b.minutes)} committed.`) : t("Cerraste la sesión de esta semana como «No fue necesario».", "You closed this week's session as \"Not needed\".")}</p>
        <button type="button" className="link small" disabled={pending} onClick={() => run(() => reopenBlock(b.id))}>{t("Abrir de nuevo", "Open again")}</button>
      </div>
    );
    if (b?.timerAt) return (
      <div className="lp-ses" data-state="run">
        <p className="dy-run" role="status">
          <span className="dy-run-dot" aria-hidden />
          <span>{t("Sesión en marcha", "Session running")} · <Tick since={b.timerAt} es={es} />{b.real > 0 ? t(` · ya llevabas ${hm(b.real)}`, ` · ${hm(b.real)} already counted`) : ""} · {t(`comprometidos ${hm(b.minutes)}`, `${hm(b.minutes)} committed`)}</span>
          <button type="button" className="sm secondary" disabled={pending} onClick={() => run(() => stopTimer(b.id))}>■ {t("Detener", "Stop")}</button>
          <button type="button" className="sm" aria-expanded={finish} onClick={() => setFinish(!finish)}>{t("Finalizar la sesión", "Finish the session")}</button>
        </p>
        <p className="src">{t("Puedes salir de esta página y volver: el cronómetro sigue. «Detener» cuenta el tiempo y deja la sesión abierta para continuarla.", "You can leave this page and come back: the timer keeps going. \"Stop\" counts the time and leaves the session open to continue it.")}</p>
        {finishForm}
      </div>
    );
    if (b) return (
      <div className="lp-ses" data-state={S.state}>
        <p className="lp-ses-t">
          {b.real > 0
            ? t(`Llevas ${hm(b.real)} de ${hm(b.minutes)} en la sesión de esta semana.`, `You have ${hm(b.real)} of ${hm(b.minutes)} in this week's session.`)
            : S.state === "late" ? t(`Tu sesión de esta semana estaba para el ${when}. La semana sigue: puedes hacerla ahora.`, `This week's session was set for ${when}. The week is still going: you can hold it now.`)
            : S.state === "today" ? t(`Tu sesión es hoy${b.start == null ? "" : ` a las ${clock(b.start)}`}: ${hm(b.minutes)}.`, `Your session is today${b.start == null ? "" : ` at ${clock(b.start)}`}: ${hm(b.minutes)}.`) + moved
            : t(`Tu sesión de esta semana es el ${when}: ${hm(b.minutes)}.`, `This week's session is on ${when}: ${hm(b.minutes)}.`) + moved}
        </p>
        <div className="lp-acts">
          <button type="button" className="sm" disabled={pending} onClick={() => run(() => startSession())}>▶ {b.real > 0 ? t("Continuar la sesión", "Continue the session") : S.state === "upcoming" ? t("Empezar ahora", "Start now") : t("Empezar la sesión", "Start the session")}</button>
          <button type="button" className="sm secondary" aria-expanded={finish} onClick={() => setFinish(!finish)}>{t("Finalizar la sesión", "Finish the session")}</button>
          <Link className="small" href={`/mi-plan?w=${view.week}`}>{t("Moverla en Mi semana", "Move it in My week")}</Link>
        </div>
        {finishForm}
      </div>
    );
    if (S.state === "late" || S.state === "removed") return (
      <div className="lp-ses" data-state={S.state}>
        <p className="lp-ses-t">{S.state === "removed" ? t("Quitaste la sesión de esta semana. Si cambias de idea, puedes hacerla igual.", "You took this week's session out. If you change your mind, you can still hold it.") : t(`Tu sesión de esta semana era el ${day(S.day)}. La semana sigue: puedes hacerla ahora.`, `This week's session was on ${day(S.day)}. The week is still going: you can hold it now.`)}</p>
        <div className="lp-acts"><button type="button" className="sm" disabled={pending} onClick={() => run(() => startSession())}>▶ {t("Empezar la sesión", "Start the session")}</button></div>
      </div>
    );
    if (S.state === "off") return <p className="note" role="status">{t("Esta semana no tiene un día hábil para ti (festivos o ausencia aprobada), así que no hay sesión.", "This week has no working day for you (holidays or approved absence), so there is no session.")}</p>;
    return null;
  })();

  // ---------- The four lists ----------
  const dismissLabel = (list: ListKey) => (list === "quiet" ? t("No requiere acción", "No action needed") : t("Descartar", "Dismiss"));
  const lineCard = (l: SessionLine) => {
    const o = open?.key === l.key ? open.what : null;
    return (
      <li key={l.key} className="wk-sug lp-line" data-tone={l.tone} data-fam={l.family}>
        <b className="lp-line-t">{l.title}</b>
        <p className="small">{l.detail}</p>
        {(l.tone !== "info" || l.code) && (
          <div className="wk-sug-m">
            {l.tone === "risk" ? <span className="sig risk">{t("En riesgo", "At risk")}</span> : l.tone === "attn" ? <span className="sig attn">{t("Por cuidar", "Needs care")}</span> : null}
            {l.code && <span className="src">{l.code}</span>}
          </div>
        )}
        <div className="wk-sug-a">
          <Link className="btn sm secondary" href={l.href}>{t("Abrir", "Open")}</Link>
          <button type="button" className="sm" disabled={pending} onClick={() => run(() => scheduleSuggestion(l.key, view.week))}>{t("Agendar", "Schedule")}</button>
          {l.goal ? <span className="sig ok">{t("Ya es objetivo", "Already an objective")}</span> : <button type="button" className="sm secondary" disabled={pending} onClick={() => run(() => lineGoal(l.key))}>{t("Convertir en objetivo", "Make it an objective")}</button>}
        </div>
        <div className="wk-sug-x">
          <button type="button" className="link small" aria-expanded={o === "snooze"} onClick={() => setOpen(o === "snooze" ? null : { key: l.key, what: "snooze" })}>{t("Posponer", "Postpone")}</button>
          {l.list === "prospects" && view.people.length > 0 && <button type="button" className="link small" aria-expanded={o === "pass"} onClick={() => setOpen(o === "pass" ? null : { key: l.key, what: "pass" })}>{t("Pasar a…", "Hand to…")}</button>}
          {l.list === "mail" ? (
            <>
              <button type="button" className="link small" disabled={pending} onClick={() => run(() => attendReply(l.key))}>{t("Ya la atendí", "Already attended")}</button>
              <button type="button" className="link small" disabled={pending} onClick={() => run(() => markSuggestion(l.key, "DISMISSED", "attn"))}>{t("No requiere respuesta", "No answer needed")}</button>
            </>
          ) : l.list === "prospects" ? (
            <button type="button" className="link small" disabled={pending} onClick={() => run(() => dismissProspect(l.refId))}>{dismissLabel(l.list)}</button>
          ) : (
            <button type="button" className="link small" disabled={pending} onClick={() => run(() => markSuggestion(l.key, "DISMISSED", l.tone))}>{dismissLabel(l.list)}</button>
          )}
        </div>
        {o === "snooze" && (
          <form className="wk-inline" onSubmit={(e) => { e.preventDefault(); const until = String(new FormData(e.currentTarget).get("until") ?? ""); setOpen(null); run(() => markSuggestion(l.key, "SNOOZED", l.tone, until)); }}>
            <label>{t("Vuelve a aparecer el", "It comes back on")}<input type="date" name="until" defaultValue={nextMonday} required /></label>
            <button type="submit" className="sm secondary">{t("Posponer hasta ese día", "Postpone until that day")}</button>
          </form>
        )}
        {o === "pass" && (
          <form className="wk-inline" onSubmit={(e) => { e.preventDefault(); const to = String(new FormData(e.currentTarget).get("to") ?? ""); setOpen(null); run(() => passProspect(l.refId, to)); }}>
            <label>{t("Pasárselo a", "Hand it to")}<select name="to" required defaultValue=""><option value="" disabled>{t("Elige una persona", "Choose a person")}</option>{view.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <button type="submit" className="sm secondary">{t("Pasar", "Hand over")}</button>
          </form>
        )}
      </li>
    );
  };

  const keptText = (k: KeptLine) => {
    const list = listOf(k.key);
    if (k.state === "SNOOZED") return t(`pospuesta hasta el ${day(k.until)}`, `postponed until ${day(k.until)}`);
    if (k.state === "DELEGATED") return t("delegada", "delegated");
    if (k.state === "ATTENDED") return t("ya la atendiste", "already attended");
    return list === "mail" ? t("no requiere respuesta", "no answer needed") : list === "quiet" ? t("no requiere acción", "no action needed") : t("descartada", "dismissed");
  };

  // ---------- Objectives of the week ----------
  const refHref = (g: GoalRow) => (!g.refId ? null : g.refKind === "ACCOUNT" ? `/accounts/${g.refId}` : g.refKind === "SUPPLIER" ? `/suppliers/${g.refId}` : g.refKind === "DEAL" ? `/deals/${g.refId}` : g.refKind === "PROSPECT" ? `/mercado/prospectos#p-${g.refId}` : g.refKind === "MAIL" ? "/correo/respuestas" : null);
  const countsText = (g: GoalRow) => {
    const k = isGoalKind(g.kind) ? GOAL[g.kind] : GOAL.OTHER;
    if (!g.progress.counted || !k.counts) return t("SOLU no tiene un dato para contar este objetivo: el avance lo marcas tú.", "SOLU has no fact to count this objective: you mark the progress.");
    return g.refId ? t("SOLU cuenta solo lo que quede registrado sobre este registro.", "SOLU counts only what is recorded about this record.") : tx(k.counts);
  };
  const goalRow = (g: GoalRow) => {
    const p = g.progress, met = p.total >= p.target;
    const pct = (n: number) => `${Math.min(100, (n / Math.max(1, p.target)) * 100)}%`;
    const href = refHref(g);
    return (
      <li key={g.id} className="lp-goal" data-met={met || undefined}>
        <div className="lp-goal-h">
          <b>{g.text}</b>
          <span className="sig wait">{tx((isGoalKind(g.kind) ? GOAL[g.kind] : GOAL.OTHER).name)}</span>
          {g.carried && <span className="sig info">{g.from ? t(`Viene de la semana del ${dm.format(new Date(`${g.from}T00:00:00Z`))}`, `Comes from the week of ${dm.format(new Date(`${g.from}T00:00:00Z`))}`) : t("Viene de una semana anterior", "Comes from an earlier week")}</span>}
          {g.result && <span className={`sig ${RESULT[g.result].sig}`}>{t(`${RESULT[g.result].name.es} · confirmado por ti`, `${RESULT[g.result].name.en} · confirmed by you`)}</span>}
          {met && <span className="sig ok">{t("Meta alcanzada", "Target reached")}</span>}
        </div>
        {g.refLabel && <span className="small">{t("Sobre", "About")}: {href ? <Link href={href}>{g.refLabel}</Link> : g.refLabel}</span>}
        <div className="lp-meter" role="img" aria-label={progressText(p, es)}>
          <i className="lp-meter-r" style={{ width: pct(Math.min(p.recorded, p.target)) }} />
          <i className="lp-meter-m" style={{ width: pct(Math.max(0, Math.min(p.manual, p.target - Math.min(p.recorded, p.target)))) }} />
        </div>
        <span className="lp-prog">{progressText(p, es)}</span>
        <span className="src">{countsText(g)}</span>
        {cur && (
          <div className="lp-goal-a">
            <button type="button" className="sm secondary" disabled={pending} onClick={() => run(() => bumpGoal(g.id, 1))}>{t("+1 a mano", "+1 by hand")}</button>
            {g.manual > 0 && <button type="button" className="sm secondary" disabled={pending} onClick={() => run(() => bumpGoal(g.id, -1))} aria-label={t("Quitar 1 de lo marcado a mano", "Remove 1 from what was marked by hand")}>−1</button>}
            <button type="button" className="link small" aria-expanded={editGoalId === g.id} onClick={() => setEditGoalId(editGoalId === g.id ? null : g.id)}>{t("Cambiar", "Change")}</button>
            <button type="button" className="link small" disabled={pending} onClick={() => { if (window.confirm(t(`¿Quitar «${g.text}» de tus objetivos de esta semana?`, `Remove "${g.text}" from this week's objectives?`))) run(() => removeGoal(g.id)); }}>{t("Quitar", "Remove")}</button>
          </div>
        )}
        {cur && editGoalId === g.id && (
          <form className="lp-form" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); run(() => editGoal(g.id, { text: String(f.get("text") ?? ""), target: String(f.get("target") ?? "") }), (r) => { if (r.ok) setEditGoalId(null); }); }}>
            <label className="lp-wide">{t("Objetivo", "Objective")}<input name="text" defaultValue={g.text} maxLength={160} required /></label>
            <label>{t("Meta (número)", "Target (number)")}<input type="number" name="target" min={1} max={MONDAY.targetMax} step={1} defaultValue={g.target} required inputMode="numeric" /></label>
            <div className="lp-form-a">
              <button type="submit" className="sm" disabled={pending}>{t("Guardar", "Save")}</button>
              <button type="button" className="sm secondary" onClick={() => setEditGoalId(null)}>{t("Cancelar", "Cancel")}</button>
            </div>
          </form>
        )}
      </li>
    );
  };
  const K = GOAL[kind];
  const n = Math.max(1, Math.round(Number(target) || 1));

  return (
    <div className="lp" data-busy={pending || undefined}>
      <section className="card lp-commit" id="compromiso" aria-labelledby="lp-c-h">
        <div className="wk-sec-h"><h2 id="lp-c-h">{t("Tu compromiso", "Your commitment")}</h2></div>
        {commitBox}
        {sessionBox}
        <p className="src lp-who">{tx(WHO_SEES)} <a href="#lo-que-ven">{t("Ver lo que ven de mí", "See what is seen of me")}</a></p>
      </section>

      {cur && (
        <section className="lp-lists" id="listas" aria-labelledby="lp-l-h">
          <div className="wk-sec-h">
            <h2 id="lp-l-h">{t("Qué mirar en tu sesión", "What to look at in your session")}</h2>
            <span className="src">{t("Cuatro listas cortas, lo más importante primero. Cada línea dice por qué está aquí, y tú decides qué hacer con ella.", "Four short lists, the most important first. Each line says why it is here, and you decide what to do with it.")}</span>
          </div>
          <div className="lp-grid">
            {LISTS.map((list) => {
              const L = view.lists[list];
              const shown = more[list] ? L.lines : L.lines.slice(0, MONDAY.listFirst);
              const rest = L.lines.length - MONDAY.listFirst;
              return (
                <section key={list} className="lp-list" aria-labelledby={`lp-${list}-h`}>
                  <h3 id={`lp-${list}-h`}>{tx(LIST[list].name)}{L.lines.length > 0 && <span className="src"> {L.lines.length}</span>}</h3>
                  {list === "mail" && <p className="src">{t("Son las respuestas a correos enviados desde SOLU que aún no tienen una respuesta tuya desde SOLU. SOLU todavía no sabe qué correos marcaste o dejaste sin responder en tu buzón personal: esos míralos en ", "These are the replies to emails sent from SOLU that have no answer of yours from SOLU yet. SOLU does not yet know which emails you flagged or left unanswered in your personal mailbox: look at those in ")}<Link href="/comunicacion/buzon">{t("Correos del buzón", "Mailbox emails")}</Link>.</p>}
                  {L.closed ? <p className="src">{t("«Explorar prospectos» no está entre las pantallas de tu perfil, así que esta lista no aplica para ti.", "\"Explore prospects\" is not among the screens of your profile, so this list does not apply to you.")}</p>
                    : L.lines.length === 0 && L.total > 0 ? <p className="src">{t("Nada por decidir aquí por ahora: lo que había ya lo agendaste, lo pospusiste o lo marcaste.", "Nothing to decide here for now: what was here you already scheduled, postponed or marked.")}</p>
                    : L.lines.length === 0 ? <p className="src">{tx(LIST[list].empty)}{list === "prospects" ? <> <Link href="/mercado/prospectos">{t("Buscar en Explorar prospectos", "Search in Explore prospects")}</Link></> : null}</p>
                    : <ul className="wk-sugs">{shown.map(lineCard)}</ul>}
                  {rest > 0 && <button type="button" className="link small" onClick={() => setMore((m) => ({ ...m, [list]: !m[list] }))}>{more[list] ? t("Ver menos", "See fewer") : rest === 1 ? t("Ver 1 más", "See 1 more") : t(`Ver las ${rest} más`, `See ${rest} more`)}</button>}
                  {list === "quiet" && L.total > QUIET_SHOWN && <p className="src">{t(`En total, ${L.total} clientes tuyos llevan ${QUIET_CUSTOMER_DAYS} días o más sin contacto registrado. SOLU trae aquí hasta ${QUIET_SHOWN}, los más importantes primero.`, `In all, ${L.total} of your customers have gone ${QUIET_CUSTOMER_DAYS} days or more with no contact on record. SOLU brings up to ${QUIET_SHOWN} here, the most important first.`)}</p>}
                </section>
              );
            })}
          </div>
          {view.kept.length > 0 && (
            <details className="wk-kept lp-kept">
              <summary>{t(`Pospuestas, descartadas y atendidas (${view.kept.length})`, `Postponed, dismissed and attended (${view.kept.length})`)}</summary>
              <ul>
                {view.kept.map((k) => (
                  <li key={k.key}>
                    <span><b>{k.title}</b> <span className="src">{keptText(k)}</span></span>
                    <button type="button" className="link small" disabled={pending} onClick={() => run(() => unmarkSuggestion(k.key))}>{t("Traer de vuelta", "Bring back")}</button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}

      <section className="card lp-goals" id="objetivos" aria-labelledby="lp-g-h">
        <div className="wk-sec-h">
          <h2 id="lp-g-h">{t("Objetivos de la semana", "Objectives of the week")}</h2>
          {view.goals.length > 0 && <span className="src">{view.goals.length}</span>}
          <span className="grow" />
          {cur && !newGoal && <button type="button" className="sm secondary" onClick={() => setNewGoal(true)}>{t("+ Objetivo propio", "+ My own objective")}</button>}
        </div>
        <p className="src">{t("SOLU cuenta el avance solo con lo que queda registrado. Lo que no puede contar lo marcas tú, y siempre se muestra aparte como «marcado a mano».", "SOLU counts progress only from what is on record. What it cannot count you mark yourself, and it always shows apart as \"marked by hand\".")}</p>
        {view.goals.length === 0 ? (
          <p className="small muted lp-none">{cur ? t("Aún no tienes objetivos esta semana. Puedes añadir los que SOLU sugiere, convertir una línea de las listas en objetivo o escribir uno propio.", "You have no objectives this week yet. You can add the ones SOLU suggests, turn a line of the lists into an objective or write your own.") : t("Esa semana no tuvo objetivos.", "That week had no objectives.")}</p>
        ) : <ul className="lp-goal-l">{view.goals.map(goalRow)}</ul>}

        {cur && view.suggested.length > 0 && (
          <div className="lp-sugg">
            <h3>{t("SOLU sugiere", "SOLU suggests")}</h3>
            <p className="src">{t("De 3 a 5 objetivos suelen bastar para una semana. Tú decides cuáles entran; la meta la cambias después con «Cambiar».", "3 to 5 objectives are usually enough for a week. You decide which go in; change the target afterwards with \"Change\".")}</p>
            <ul>
              {view.suggested.map((s) => (
                <li key={s.kind}>
                  <span><b>{tx(GOAL[s.kind].text(s.target))}</b> <span className="src">{tx(s.why)}</span></span>
                  <button type="button" className="sm secondary" disabled={pending} onClick={() => run(() => addGoal({ kind: s.kind, target: s.target }))}>{t("Añadir", "Add")}</button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {cur && newGoal && (
          <form className="lp-form lp-new" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); run(() => addGoal({ kind, target: n, text: String(f.get("text") ?? ""), link: String(f.get("link") ?? "") }), (r) => { if (r.ok) setNewGoal(false); }); }}>
            <label>{t("Tipo de objetivo", "Type of objective")}
              <select name="kind" value={kind} onChange={(e) => { if (isGoalKind(e.target.value)) setKind(e.target.value); }}>{GOAL_KINDS.map((k) => <option key={k} value={k}>{tx(GOAL[k].name)}</option>)}</select>
            </label>
            <label>{t("Meta (número)", "Target (number)")}<input type="number" name="target" min={1} max={MONDAY.targetMax} step={1} value={target} onChange={(e) => setTarget(e.target.value)} required inputMode="numeric" /></label>
            <label className="lp-wide">{kind === "OTHER" ? t("Qué quieres lograr", "What you want to achieve") : t("Con tus palabras (opcional)", "In your own words (optional)")}
              <input name="text" maxLength={160} required={kind === "OTHER"} placeholder={kind === "OTHER" ? "" : tx(K.text(n))} />
            </label>
            <label className="lp-wide">{t("Relacionado con (opcional)", "Related to (optional)")}
              <input name="link" maxLength={160} list="lp-links" placeholder={t("Código de una Necesidad, o nombre de un cliente o proveedor", "Code of a Need, or name of a customer or supplier")} />
            </label>
            <datalist id="lp-links">{links.map((l) => <option key={l} value={l} />)}</datalist>
            <p className="src lp-wide">{K.counts ? tx(K.counts) : t("SOLU no tiene un dato para contar este tipo de objetivo: el avance lo marcas tú.", "SOLU has no fact to count this type of objective: you mark the progress.")} {K.counts ? t("Si lo relacionas con un cliente, proveedor o Necesidad, SOLU cuenta solo lo que pase con ese registro.", "If you relate it to a customer, supplier or Need, SOLU counts only what happens with that record.") : ""}</p>
            <div className="lp-form-a">
              <button type="submit" disabled={pending}>{t("Añadir objetivo", "Add objective")}</button>
              <button type="button" className="secondary" onClick={() => setNewGoal(false)}>{t("Cancelar", "Cancel")}</button>
            </div>
          </form>
        )}
        {!cur && <p className="src">{t("Los objetivos se fijan y se cambian en la semana en curso.", "Objectives are set and changed in the week in course.")}</p>}
      </section>

      <div className="wk-toast" role="status" aria-live="polite" data-ok={msg ? (msg.ok ? "1" : "0") : undefined}>{msg?.text}</div>
    </div>
  );
}
