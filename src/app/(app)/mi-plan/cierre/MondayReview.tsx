"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import type { MondayReview as Review, ReviewGoal } from "@/lib/monday";
import { GOAL, isGoalKind, RESULT, RESULTS, reviewProgressText, reviewTime, tallyText, WHO_SEES_REVIEW, type GoalResult } from "@/lib/monday-rules";
import { hm } from "@/lib/week-rules";
import { carryGoal, closeWeek, confirmGoal, uncarryGoal, type Done } from "../actions";
import { failed, useToast } from "./WeekCloseActions";

// «CIERRE DE LA SEMANA» · the review of «Lunes de prospección» (owner, 2026-12-22, delivery 2): the time the person
// committed against the real time of their session, and each objective with its target and progress. SOLU proposes
// how each one ended; the person confirms it or says otherwise, and may add what happened. What was left can go on to
// the next Monday. Support, never control: facts, and the person's own word.

type Run = (f: () => Promise<Done>, after?: (ok: boolean) => void) => void;
/** The closing already made, to make it again with the figures of now: the same note, nothing asked twice. */
export type CloseAgain = { w: string; note: string | null; via: string | null; figures: Record<string, number> };

function GoalReview({ g, r, es, pending, run }: { g: ReviewGoal; r: Review; es: boolean; pending: boolean; run: Run }) {
  const t = (a: string, b: string) => (es ? a : b);
  const name = (x: GoalResult) => (es ? RESULT[x].name.es : RESULT[x].name.en);
  const [editing, setEditing] = useState(false);
  // null = the person has not chosen anything in this form: it shows what they confirmed before, or what SOLU proposes
  const [pick, setPick] = useState<GoalResult | null>(null);
  const [note, setNote] = useState(g.note ?? "");
  const p = g.progress, pct = (n: number) => `${Math.min(100, (n / Math.max(1, p.target)) * 100)}%`;
  const dm = new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { day: "numeric", month: "short", timeZone: "UTC" });
  const weekName = (w: string) => dm.format(new Date(`${w}T00:00:00Z`));
  const asking = !g.result || editing;
  const chosen = pick ?? g.result ?? g.proposed;
  const cancel = () => { setEditing(false); setPick(null); setNote(g.note ?? ""); };

  return (
    <li className="lp-goal lp-rv-goal" data-result={g.result ?? undefined}>
      <div className="lp-goal-h">
        <b>{g.text}</b>
        <span className="sig wait">{es ? (isGoalKind(g.kind) ? GOAL[g.kind] : GOAL.OTHER).name.es : (isGoalKind(g.kind) ? GOAL[g.kind] : GOAL.OTHER).name.en}</span>
        {g.carried && <span className="sig info">{g.from ? t(`Viene de la semana del ${weekName(g.from)}`, `Comes from the week of ${weekName(g.from)}`) : t("Viene de una semana anterior", "Comes from an earlier week")}</span>}
        {g.result && <span className={`sig ${RESULT[g.result].sig}`}>{t(`${name(g.result)} · confirmado por ti`, `${name(g.result)} · confirmed by you`)}</span>}
      </div>
      {g.refLabel && <span className="small">{t("Sobre", "About")}: {g.refLabel}</span>}
      <div className="lp-meter" role="img" aria-label={reviewProgressText(p, es)}>
        <i className="lp-meter-r" style={{ width: pct(Math.min(p.recorded, p.target)) }} />
        <i className="lp-meter-m" style={{ width: pct(Math.max(0, Math.min(p.manual, p.target - Math.min(p.recorded, p.target)))) }} />
      </div>
      <span className="lp-prog">{reviewProgressText(p, es)}</span>

      {asking ? (
        <div className="lp-rv-ask">
          <span className="src">
            {g.proposed ? t(`SOLU propone: ${name(g.proposed)}. Tú lo confirmas o eliges otro.`, `SOLU proposes: ${name(g.proposed)}. You confirm it or choose another.`)
              : !r.ending ? t("La semana sigue: SOLU aún no propone nada para este objetivo.", "The week is still going: SOLU proposes nothing for this objective yet.")
              : t("SOLU no tiene un dato para contar este objetivo: tú dices cómo quedó.", "SOLU has no fact to count this objective: you say how it ended.")}
          </span>
          <div className="lp-rv-choice" role="group" aria-label={t("Cómo quedó este objetivo", "How this objective ended")}>
            {RESULTS.map((x) => <button key={x} type="button" className={chosen === x ? "sm" : "sm secondary"} aria-pressed={chosen === x} onClick={() => setPick(x)}>{name(x)}</button>)}
          </div>
          <label className="cz-lbl lp-rv-note">
            <span>{t("¿Qué pasó? (opcional, solo para ti)", "What happened? (optional, only for you)")}</span>
            <textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("Ej.: Dos clientes pidieron que los llamara la otra semana.", "E.g.: Two customers asked me to call them next week.")} />
          </label>
          <div className="lp-goal-a">
            <button type="button" className="sm" disabled={pending || !chosen} onClick={() => run(() => confirmGoal(g.id, { result: chosen!, note }), (ok) => { if (ok) { setEditing(false); setPick(null); } })}>{t("Confirmar cómo quedó", "Confirm how it ended")}</button>
            {editing && <button type="button" className="link small" onClick={cancel}>{t("Cancelar", "Cancel")}</button>}
          </div>
        </div>
      ) : (
        <div className="lp-rv-done">
          {g.note && <p className="dy-said">{g.note}</p>}
          {g.proposed && g.proposed !== g.result && <span className="src">{t(`Con lo registrado, SOLU proponía: ${name(g.proposed)}.`, `From what is on record, SOLU proposed: ${name(g.proposed)}.`)}</span>}
          <div className="lp-goal-a">
            <button type="button" className="link small" onClick={() => { setPick(null); setNote(g.note ?? ""); setEditing(true); }}>{t("Cambiar", "Change")}</button>
          </div>
        </div>
      )}

      {g.carriedTo ? (
        <div className="lp-goal-a lp-rv-carry">
          <span className="src">{t(`Lo que faltó pasa a tus objetivos de la semana del ${weekName(g.carriedTo)}.`, `What was left goes on to your objectives of the week of ${weekName(g.carriedTo)}.`)}</span>
          <button type="button" className="link small" disabled={pending} onClick={() => run(() => uncarryGoal(g.id))}>{t("Deshacer", "Undo")}</button>
        </div>
      ) : g.canCarry ? (
        <div className="lp-goal-a lp-rv-carry">
          <button type="button" className="sm secondary" disabled={pending} onClick={() => run(() => carryGoal(g.id))}>{t("Pasar al lunes siguiente", "Pass to next Monday")}</button>
          <span className="src">{t(`Lo que faltó irá a la semana del ${weekName(r.carryTo)}.`, `What was left will go to the week of ${weekName(r.carryTo)}.`)}</span>
        </div>
      ) : null}
    </li>
  );
}

export function MondayReview({ es, r, again }: { es: boolean; r: Review; again: CloseAgain | null }) {
  const t = (a: string, b: string) => (es ? a : b);
  const [pending, start] = useTransition();
  const toast = useToast();
  const run: Run = (f, after) => start(async () => {
    try { const d = await f(); toast.setMsg({ text: d.msg, ok: d.ok }); after?.(d.ok); } catch { toast.setMsg(failed(es)); }
  });
  // «Guardar las cifras de ahora»: the week is closed again as it was closed (same note), so every figure kept is of this moment.
  const keepNow = (a: CloseAgain) => start(async () => {
    try {
      const d = await closeWeek(a.w, { note: a.note ?? undefined, via: a.via === "VOICE" || a.via === "TEXT" ? a.via : undefined, figures: a.figures });
      toast.setMsg({ text: d.ok ? t("Listo: quedaron guardadas las cifras de ahora.", "Done: the current figures are saved.") : d.msg, ok: d.ok });
    } catch { toast.setMsg(failed(es)); }
  });
  const dayLong = new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });
  const whenClosed = (iso: string) => new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { weekday: "long", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Bogota" }).format(new Date(iso));
  const T = r.time, door = `/mi-plan/prospeccion${r.isCurrent ? "" : `?w=${r.week}`}`;
  const nothing = T.committed == null && r.goals.length === 0;

  return (
    <section className="card mblock lp-rv" id="lunes" aria-labelledby="h-lunes">
      <div className="bhead">
        <b id="h-lunes">{t("TU LUNES DE PROSPECCIÓN: COMPROMISO Y OBJETIVOS", "YOUR PROSPECTING MONDAY: COMMITMENT AND OBJECTIVES")}</b>
        {r.goals.length > 0 && <span>{tallyText(r.goals.map((g) => g.result), es)}</span>}
        <span className="grow" />
        <Link className="small" href={door}>{t("Abrir Lunes de prospección", "Open Prospecting Monday")}</Link>
      </div>

      {r.frozenAt && (
        <p className="src lp-rv-kept">
          {t(`Cifras guardadas al cerrar la semana (${whenClosed(r.frozenAt)}).`, `Figures kept when the week was closed (${whenClosed(r.frozenAt)}).`)}
          {r.changed && t(" Desde entonces el registro cambió.", " The record has changed since then.")}
          {r.changed && again && <> <button type="button" className="link small" disabled={pending} onClick={() => keepNow(again)}>{t("Guardar las cifras de ahora", "Save the current figures")}</button></>}
        </p>
      )}

      <div className="lp-rv-time">
        {T.committed != null && T.state !== "off" && (
          <dl className="cw-out">
            <div><dt>{t("Tiempo comprometido", "Committed time")}</dt><dd>{hm(T.committed)}</dd></div>
            <div><dt>{t("Tiempo real de la sesión", "Real time of the session")}</dt><dd>{T.real > 0 ? hm(T.real) : "—"}</dd></div>
          </dl>
        )}
        <p className="lp-rv-line">{reviewTime({ committed: T.committed, real: T.real, held: T.held, state: T.state, paused: T.paused, isCurrent: r.isCurrent }, es)}</p>
      </div>

      {r.goals.length === 0 ? (
        <p className="quiet-p">
          {r.isCurrent ? t("Esta semana aún no tiene objetivos.", "This week has no objectives yet.") : t("Esa semana no tuvo objetivos.", "That week had no objectives.")}
          {r.isCurrent && <> <Link href={nothing ? "/mi-plan/prospeccion#compromiso" : "/mi-plan/prospeccion#objetivos"}>{nothing ? t("Definir mi compromiso y mis objetivos", "Set my commitment and my objectives") : t("Definir mis objetivos", "Set my objectives")}</Link></>}
        </p>
      ) : (
        <>
          {!r.ending && r.lastDay && (
            <p className="src">{t(`La semana sigue. SOLU propone cómo quedó cada objetivo desde el ${dayLong.format(new Date(`${r.lastDay}T00:00:00Z`))}, tu último día hábil de la semana; un objetivo que ya llegó a su meta se propone como cumplido desde ya.`, `The week is still going. SOLU proposes how each objective ended from ${dayLong.format(new Date(`${r.lastDay}T00:00:00Z`))}, your last working day of the week; an objective that already reached its target is proposed as met right away.`)}</p>
          )}
          <ul className="lp-goal-l">{r.goals.map((g) => <GoalReview key={g.id} g={g} r={r} es={es} pending={pending} run={run} />)}</ul>
        </>
      )}

      <p className="src lp-who">{es ? WHO_SEES_REVIEW.es : WHO_SEES_REVIEW.en} <Link href={`${door}#lo-que-ven`}>{t("Ver lo que ven de mí", "See what is seen of me")}</Link></p>
      {toast.node}
    </section>
  );
}
