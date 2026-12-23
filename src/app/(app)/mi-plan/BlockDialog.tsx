"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { BlockLog, WeekBlock, WeekSeriesRow } from "@/lib/week";
import { ACTIVITIES, activityLabel, activityOf, clock, FAMILIES, FAMILY, hm, type Family } from "@/lib/week-rules";
import { companyDayOf, offeredNext, plannedVsReal, RESULT, RESULTS, resultName, timerText, TIMER_MAX_MIN, type Result } from "@/lib/day-rules";
import { MicButton, VoicePanel } from "./VoicePanel";
import { addBlock, closeBlock, delegateBlock, editBlock, logProgress, removeBlock, removeEntry, reopenBlock, saveSeries, startTimer, stopTimer, toNextWeek, type Done } from "./actions";

// The window of a work block, the same one in Mi semana and in Mi día (owner's document §17): «Iniciar» and
// «Detener» its timer, «🎙 Registrar por voz», «Finalizar» with what changed, «Registrar avance», «Añadir nota»,
// «Reprogramar», «Delegar», open what it is tied to, and change the block itself. A new block and a weekly series use
// the form alone; «Registrar por voz» from «Tu día» opens the voice alone and SOLU finds the block.

export const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];
export type Panel = "close" | "progress" | "note" | "delegate" | "voice";
export type Dlg =
  | { mode: "add"; day: string; time: string; family: Family | null; repeat: boolean }
  | { mode: "edit"; block: WeekBlock; /** the part that starts open */ panel?: Panel; result?: Result; /** the form to change the block starts open (Mi semana) */ form?: boolean }
  | { mode: "series"; s: WeekSeriesRow }
  /** «🎙 Registrar por voz» from «Tu día»: SOLU finds which block it was about (or it was not planned) */
  | { mode: "voice" };
type Run = (fn: () => Promise<Done>) => void;
type Common = { start: string; people: { id: string; name: string }[]; es: boolean; links: string[]; pending: boolean; close: () => void; run: Run };

export function FamIcon({ f }: { f: Family | null }) {
  const p = { width: 12, height: 12, viewBox: "0 0 12 12", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  if (f === "FUTURO") return <svg {...p}><path d="M2 10 10 2M5 2h5v5" /></svg>;
  if (f === "CONVERTIR") return <svg {...p}><circle cx="6" cy="6" r="4.2" /><circle cx="6" cy="6" r="1.2" fill="currentColor" /></svg>;
  if (f === "CUMPLIR") return <svg {...p}><path d="M1.5 4 6 1.8 10.5 4v4L6 10.2 1.5 8zM1.5 4 6 6.2 10.5 4M6 6.2v4" /></svg>;
  if (f === "CAJA") return <svg {...p}><circle cx="6" cy="6" r="4.4" /><path d="M7.4 4.6c-.9-.8-2.8-.5-2.8.6 0 1.3 2.8.6 2.8 1.9 0 1.1-2 1.3-2.9.4M6 3.3v5.4" /></svg>;
  if (f === "RECURSOS") return <svg {...p}><path d="M1.5 3.5h9M1.5 6h9M1.5 8.5h9" /><circle cx="4" cy="3.5" r="1.1" fill="var(--surface)" /><circle cx="8" cy="6" r="1.1" fill="var(--surface)" /><circle cx="5" cy="8.5" r="1.1" fill="var(--surface)" /></svg>;
  return <svg {...p}><circle cx="6" cy="6" r="4.2" strokeDasharray="2 2" /></svg>;
}

/** The running clock of a block. `stale`: it was left open (more than eight hours, or since another day), so its
 *  time will not be counted and the person tells it by hand. Nothing shows until the browser has the hour. */
export function useTimer(since: string | null) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (!since) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [since]);
  if (!since || now == null) return null;
  const from = new Date(since).getTime();
  const seconds = Math.max(0, Math.floor((now - from) / 1000));
  return { seconds, text: timerText(seconds), stale: companyDayOf(from) !== companyDayOf(now) || seconds > TIMER_MAX_MIN * 60 };
}
export function Tick({ since, es }: { since: string | null; es: boolean }) {
  const tm = useTimer(since);
  if (!tm) return null;
  return <span className="dy-tick" data-stale={tm.stale || undefined} role="timer">{tm.stale ? (es ? "quedó abierto" : "left open") : tm.text}</span>;
}

/** Company day of this instant, as the browser reads it ("2026-12-21"). */
export const todayIso = () => new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
/** The next Monday-to-Friday day after `day`. Holidays are the person's to see: the date stays editable. */
export function nextWeekday(day: string) {
  const d = new Date(`${day}T00:00:00Z`);
  do d.setUTCDate(d.getUTCDate() + 1); while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
  return d.toISOString().slice(0, 10);
}

export function BlockDialog(p: Common & { dlg: Dlg }) {
  if (p.dlg.mode === "voice") return (
    <div className="wk-form">
      <div className="wk-dlg-h"><h2 id="wk-dlg-h">{p.es ? "Registrar por voz" : "Log by voice"}</h2><button type="button" className="link" onClick={p.close} aria-label={p.es ? "Cerrar" : "Close"}>×</button></div>
      <VoicePanel es={p.es} pending={p.pending} run={p.run} onCancel={p.close} />
    </div>
  );
  return p.dlg.mode === "edit" ? <BlockCard {...p} dlg={p.dlg} /> : <BlockForm {...p} dlg={p.dlg as Exclude<Dlg, { mode: "voice" }>} />;
}

// ---------- A block that exists: what the person does with it ----------

function BlockCard({ dlg, start, people, es, links, pending, close, run }: Common & { dlg: Extract<Dlg, { mode: "edit" }> }) {
  const t = (a: string, b: string) => (es ? a : b);
  const b = dlg.block;
  const today = todayIso();
  const tm = useTimer(b.timerAt);
  const [panel, setPanel] = useState<Panel | null>(dlg.panel ?? null);
  const [result, setResult] = useState<Result | "">(dlg.result ?? "");
  const [next, setNext] = useState(dlg.result ? offeredNext(dlg.result, b.title, es) : "");
  const [nextOn, setNextOn] = useState(nextWeekday(today));
  const [worked, setWorked] = useState("");
  const [text, setText] = useState("");
  const [day, setDay] = useState(b.day < today ? today : nextWeekday(b.day > today ? b.day : today));
  const [time, setTime] = useState(b.start == null ? "" : clock(b.start));
  const [to, setTo] = useState("");
  const dayFmt = new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const asDate = (s: string) => new Date(`${s}T00:00:00Z`);
  const famName = b.family ? (es ? FAMILY[b.family].name.es : FAMILY[b.family].name.en) : t("Sin familia", "No family");
  const tied = b.dealCode ?? b.refLabel ?? b.account;
  const open = (pn: Panel) => setPanel(panel === pn ? null : pn);
  const pick = (r: Result) => {
    // The next move SOLU offers follows the result, unless the person already wrote their own.
    setNext((cur) => (!cur || (result && cur === offeredNext(result, b.title, es)) ? offeredNext(r, b.title, es) : cur));
    setResult(r);
  };
  const R = result ? RESULT[result] : null;
  const where = !R || !R.closes ? "" : b.dealId
    ? result === "WAITING" ? t(`Queda en ${b.dealCode ?? "la Necesidad"} como espera con control hasta ese día.`, `It stays on ${b.dealCode ?? "the Need"} as a controlled wait until that day.`) : t(`Queda como el siguiente movimiento de ${b.dealCode ?? "la Necesidad"}.`, `It becomes the next move of ${b.dealCode ?? "the Need"}.`)
    : t("Queda en tu semana ese día, como un bloque sin hora.", "It goes into your week on that day, as a block with no hour.");

  return (
    <div className="wk-form dy-card" data-fam={b.family ?? "NONE"}>
      <div className="wk-dlg-h"><h2 id="wk-dlg-h">{t("Bloque de trabajo", "Work block")}</h2><button type="button" className="link" onClick={close} aria-label={t("Cerrar", "Close")}>×</button></div>
      <div className="dy-card-h">
        <b><FamIcon f={b.family} /> {b.title}</b>
        <span className="small">{[famName, activityLabel(b.activity, es), dayFmt.format(asDate(b.day)), b.start == null ? t("sin hora", "no hour") : `${clock(b.start)}–${clock(b.start + b.minutes)}`, b.seriesId ? t("cada semana", "weekly") : ""].filter(Boolean).join(" · ")}</span>
        {b.purpose && <span className="small muted">{b.purpose}</span>}
        {b.from && <span className="src">{t(`Te lo pasó ${b.from}.`, `${b.from} handed it to you.`)}</span>}
        <span className="dy-pvr">{plannedVsReal(b.unplanned ? null : b.minutes, b.real, es)}{b.timerAt && !b.done ? <> · <Tick since={b.timerAt} es={es} /></> : null}</span>
      </div>
      {b.done && <p className="note okn">{b.result ? t(`Cerrado: ${resultName(b.result, true).toLowerCase()}.`, `Closed: ${resultName(b.result, false).toLowerCase()}.`) : t("Este bloque está hecho.", "This block is done.")}</p>}

      <div className="dy-acts" role="group" aria-label={t("Acciones del bloque", "Block actions")}>
        {b.done ? (
          <button type="button" className="sm secondary" disabled={pending} onClick={() => run(() => reopenBlock(b.id))}>{t("Abrir de nuevo", "Open again")}</button>
        ) : (
          <>
            {b.timerAt
              ? <button type="button" className="sm" disabled={pending} onClick={() => run(() => stopTimer(b.id))}>■ {t("Detener", "Stop")}</button>
              : <button type="button" className="sm" disabled={pending} onClick={() => run(() => startTimer(b.id))}>▶ {t("Iniciar", "Start")}</button>}
            <button type="button" className="sm" aria-expanded={panel === "voice"} onClick={() => open("voice")}>🎙 {t("Registrar por voz", "Log by voice")}</button>
            <button type="button" className="sm" aria-expanded={panel === "close" && result !== "MOVED"} onClick={() => { setPanel(panel === "close" && result !== "MOVED" ? null : "close"); if (result === "MOVED") setResult(""); }}>{t("Finalizar", "Finish")}</button>
            <button type="button" className="sm secondary" aria-expanded={panel === "progress"} onClick={() => open("progress")}>{t("Registrar avance", "Log progress")}</button>
            <button type="button" className="sm secondary" aria-expanded={panel === "note"} onClick={() => open("note")}>{t("Añadir nota", "Add note")}</button>
            <button type="button" className="sm secondary" aria-expanded={panel === "close" && result === "MOVED"} onClick={() => { if (panel === "close" && result === "MOVED") setPanel(null); else { setPanel("close"); pick("MOVED"); } }}>{t("Reprogramar", "Reschedule")}</button>
            {people.length > 0 && !b.session && <button type="button" className="sm secondary" aria-expanded={panel === "delegate"} onClick={() => open("delegate")}>{t("Delegar", "Delegate")}</button>}
          </>
        )}
        {b.session && <Link className="btn sm" href="/mi-plan/prospeccion">{t("Abrir la sesión", "Open the session")}</Link>}
        {b.href && <Link className="btn sm secondary" href={b.href}>{t("Abrir", "Open")} {tied ?? t("lo relacionado", "what it is tied to")}</Link>}
        {b.accountHref && b.accountHref !== b.href && <Link className="btn sm secondary" href={b.accountHref}>{t("Abrir cliente", "Open customer")}</Link>}
      </div>

      {panel === "voice" && !b.done && <VoicePanel key={b.id} es={es} block={{ id: b.id, title: b.title }} pending={pending} run={run} onCancel={() => setPanel(null)} />}

      {panel === "close" && !b.done && (
        <form className="dy-panel" onSubmit={(e) => { e.preventDefault(); if (!result) return; run(() => closeBlock(b.id, { result, worked, text, next: RESULT[result].closes ? next : "", nextOn, day, time })); }}>
          <fieldset className="dy-res">
            <legend>{t("¿Qué cambió?", "What changed?")}</legend>
            {RESULTS.map((r) => (
              <label key={r} className="dy-chip" data-on={result === r || undefined}>
                <input type="radio" name="result" value={r} checked={result === r} onChange={() => pick(r)} />
                {es ? RESULT[r].name.es : RESULT[r].name.en}
              </label>
            ))}
          </fieldset>
          {R && !R.closes && (
            <div className="wk-row">
              <label>{t("Pasa al día", "Moves to")}<input type="date" value={day} onChange={(e) => setDay(e.target.value)} required /></label>
              <label>{t("Hora (opcional)", "Hour (optional)")}<input type="time" step={900} value={time} onChange={(e) => setTime(e.target.value)} /></label>
            </div>
          )}
          {R && R.closes && (
            <>
              <div className="wk-row dy-next">
                <label>{es ? R.ask.es : R.ask.en}<input value={next} onChange={(e) => setNext(e.target.value)} maxLength={200} placeholder={R.next ? "" : t("Si algo sigue, escríbelo aquí", "If something follows, write it here")} /></label>
                <label>{result === "WAITING" ? t("Hasta el", "Until") : t("Para el", "On")}<input type="date" value={nextOn} onChange={(e) => setNextOn(e.target.value)} /></label>
              </div>
              {next.trim() && <p className="src">{where}</p>}
            </>
          )}
          {R && (
            <>
              <label>{t("Tiempo real (opcional)", "Real time (optional)")}
                <input value={worked} onChange={(e) => setWorked(e.target.value)} maxLength={40} inputMode="text" placeholder={t("Ej.: 1 h 15, 45 min o 1:15", "E.g. 1 h 15, 45 min or 1:15")} />
              </label>
              <p className="src dy-time-n">
                {tm && !tm.stale ? t(`El cronómetro lleva ${tm.text}: al cerrar se cuenta ese tiempo. Si fue otro, escríbelo arriba.`, `The timer shows ${tm.text}: on closing, that time is counted. If it was different, write it above.`)
                  : tm?.stale ? t("El cronómetro quedó abierto demasiado tiempo y no se cuenta. Escribe arriba cuánto trabajaste de verdad.", "The timer was left open too long and is not counted. Write above how long you really worked.")
                  : <button type="button" className="link small" onClick={() => setWorked(hm(b.minutes))}>{t(`Fue lo planeado: ${hm(b.minutes)}`, `It was as planned: ${hm(b.minutes)}`)}</button>}
                {b.real > 0 ? <> · {t(`Ya registrado: ${hm(b.real)}`, `Already on record: ${hm(b.real)}`)}</> : null}
              </p>
              <label>{t("Nota (opcional)", "Note (optional)")}<span className="dy-field"><input value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} /><MicButton es={es} onText={(s) => setText((c) => (c ? `${c} ${s}` : s).slice(0, 1000))} /></span></label>
              <div className="wk-dlg-a"><button type="submit" disabled={pending}>{R.closes ? t("Cerrar bloque", "Close block") : t("Reprogramar", "Reschedule")}</button><button type="button" className="secondary" onClick={() => setPanel(null)}>{t("Cancelar", "Cancel")}</button></div>
            </>
          )}
          {!R && <p className="src">{t("Un clic en lo que cambió. No hace falta escribir nada más.", "One click on what changed. Nothing else needs writing.")}</p>}
        </form>
      )}

      {panel === "progress" && !b.done && (
        <form className="dy-panel" onSubmit={(e) => { e.preventDefault(); run(() => logProgress(b.id, { worked, text })); }}>
          <div className="wk-row">
            <label>{t("Trabajé", "I worked")}<input value={worked} onChange={(e) => setWorked(e.target.value)} maxLength={40} autoFocus placeholder={t("Ej.: 1 h 15, 45 min o 1:15", "E.g. 1 h 15, 45 min or 1:15")} /></label>
            <label>{t("¿Qué avanzó? (opcional)", "What moved forward? (optional)")}<span className="dy-field"><input value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} /><MicButton es={es} onText={(s) => setText((c) => (c ? `${c} ${s}` : s).slice(0, 1000))} /></span></label>
          </div>
          <p className="src">{t("El bloque sigue abierto. El tiempo cuenta en el día de hoy.", "The block stays open. The time counts on today.")}</p>
          <div className="wk-dlg-a"><button type="submit" disabled={pending || (!worked.trim() && !text.trim())}>{t("Guardar avance", "Save progress")}</button><button type="button" className="secondary" onClick={() => setPanel(null)}>{t("Cancelar", "Cancel")}</button></div>
        </form>
      )}

      {panel === "note" && !b.done && (
        <form className="dy-panel" onSubmit={(e) => { e.preventDefault(); run(() => logProgress(b.id, { text })); }}>
          <label>{t("Nota", "Note")}<span className="dy-field"><input value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} autoFocus required /><MicButton es={es} onText={(s) => setText((c) => (c ? `${c} ${s}` : s).slice(0, 1000))} /></span></label>
          {b.dealId && <p className="src">{t(`Queda también en la historia de ${b.dealCode ?? "la Necesidad"}.`, `It is also kept in the history of ${b.dealCode ?? "the Need"}.`)}</p>}
          <div className="wk-dlg-a"><button type="submit" disabled={pending || !text.trim()}>{t("Guardar nota", "Save note")}</button><button type="button" className="secondary" onClick={() => setPanel(null)}>{t("Cancelar", "Cancel")}</button></div>
        </form>
      )}

      {panel === "delegate" && !b.done && (
        <form className="dy-panel" onSubmit={(e) => { e.preventDefault(); if (to) run(() => delegateBlock(b.id, to)); }}>
          <label>{t("Delegar a", "Delegate to")}<select value={to} onChange={(e) => setTo(e.target.value)} required><option value="">{t("Elige una persona", "Choose a person")}</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <p className="src">{t("Le llega como pendiente, con tu nombre y sin hora: su semana la planea esa persona.", "They get it as a to-do, with your name and no hour: their week is theirs to plan.")}</p>
          <div className="wk-dlg-a"><button type="submit" disabled={pending || !to}>{t("Pasar", "Hand over")}</button><button type="button" className="secondary" onClick={() => setPanel(null)}>{t("Cancelar", "Cancel")}</button></div>
        </form>
      )}

      {b.log.length > 0 && (
        <details className="dy-log" open={b.log.length <= 4}>
          <summary>{t(`Lo que ha pasado en este bloque (${b.log.length})`, `What has happened on this block (${b.log.length})`)}</summary>
          <ul>{b.log.map((e) => <LogLine key={e.id} e={e} es={es} today={today} pending={pending} onRemove={() => run(() => removeEntry(e.id))} />)}</ul>
        </details>
      )}

      <details className="dy-edit" open={dlg.form || undefined}>
        <summary>{t("Cambiar el bloque", "Change the block")}</summary>
        <BlockForm dlg={dlg} start={start} people={people} es={es} links={links} pending={pending} close={close} run={run} embedded />
        <div className="wk-more">
          <div className="wk-more-a">
            {!b.done && !b.seriesId && <button type="button" className="sm secondary" disabled={pending} onClick={() => run(() => toNextWeek(b.id))}>{t("Llevar a la próxima semana", "Move to next week")}</button>}
            {!b.done && <button type="button" className="sm secondary" disabled={pending} onClick={() => run(() => removeBlock(b.id, "unplan"))}>{t("Quitar de la semana", "Take out of the week")}</button>}
            {!b.seriesId && <button type="button" className="sm danger" disabled={pending} onClick={() => { if (window.confirm(t("¿Borrar este bloque? No queda en tus pendientes.", "Delete this block? It will not stay in your to-dos."))) run(() => removeBlock(b.id, "delete")); }}>{t("Borrar", "Delete")}</button>}
          </div>
          {!b.family && <p className="src">{t("Un clic en la familia y «Guardar» deja este bloque contado donde corresponde.", "One click on the family and \"Save\" counts this block where it belongs.")}</p>}
        </div>
      </details>
    </div>
  );
}

function LogLine({ e, es, today, pending, onRemove }: { e: BlockLog; es: boolean; today: string; pending: boolean; onRemove: () => void }) {
  const t = (a: string, b: string) => (es ? a : b);
  const at = new Date(e.at);
  const hh = new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Bogota" }).format(at);
  const dd = new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const day = (s: string) => dd.format(new Date(`${s}T00:00:00Z`));
  const when = e.day === today ? hh : `${day(e.day)} · ${hh}`;
  const how = e.source === "TIMER" ? t("cronómetro", "timer") : e.source === "VOICE" ? t("por voz", "by voice") : t("a mano", "by hand");
  const body = e.kind === "TIME" ? <><b>{hm(e.minutes ?? 0)}</b> · {how}</>
    : e.kind === "NOTE" ? <>{t("Nota", "Note")}: {e.text}</>
    : e.kind === "MOVE" ? <>{t(`Reprogramado del ${day(e.day)} al ${e.nextOn ? day(e.nextOn) : ""}`, `Rescheduled from ${day(e.day)} to ${e.nextOn ? day(e.nextOn) : ""}`)}{e.text ? ` · ${e.text}` : ""}</>
    : <><b>{resultName(e.result, es)}</b>{e.text ? ` · ${e.text}` : ""}{e.next ? <> · {t("Sigue", "Next")}: {e.next}{e.nextOn ? ` (${day(e.nextOn)})` : ""}</> : null}</>;
  return (
    <li>
      <span className="src">{when}</span>
      <span className="dy-log-t">{body}</span>
      {(e.kind === "TIME" || e.kind === "NOTE") && <button type="button" className="link small" disabled={pending} onClick={onRemove}>{t("Quitar", "Remove")}</button>}
    </li>
  );
}

// ---------- The form: a new block, a weekly series, or the fields of an existing block ----------

function BlockForm({ dlg, start, es, links, pending, close, run, embedded }: Common & { dlg: Dlg; embedded?: boolean }) {
  const t = (a: string, b: string) => (es ? a : b);
  const b = dlg.mode === "edit" ? dlg.block : null;
  const s = dlg.mode === "series" ? dlg.s : null;
  const [title, setTitle] = useState(b?.title ?? s?.title ?? "");
  const [family, setFam] = useState<Family | "">(b?.family ?? s?.family ?? (dlg.mode === "add" ? dlg.family ?? "" : ""));
  const [activity, setActivity] = useState(b?.activity ?? s?.activity ?? "");
  const [day, setDay] = useState(b?.day ?? (dlg.mode === "add" ? dlg.day : start));
  const [time, setTime] = useState(b ? (b.start == null ? "" : clock(b.start)) : s ? clock(s.startMin) : dlg.mode === "add" ? dlg.time : "");
  const [minutes, setMinutes] = useState(b?.minutes ?? s?.minutes ?? 30);
  const [purpose, setPurpose] = useState(b?.purpose ?? "");
  const [link, setLink] = useState("");
  const [repeat, setRepeat] = useState(dlg.mode === "add" ? dlg.repeat : false);
  const wd0 = ((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
  const [weekdays, setWeekdays] = useState<number[]>(s?.weekdays ?? [wd0]);
  const isSeries = dlg.mode === "series";
  const names = es ? ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"] : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const acts = family ? ACTIVITIES[family] : [];
  const durations = [...new Set([...DURATIONS, minutes])].sort((x, y) => x - y);
  const heading = dlg.mode === "add" ? (repeat ? t("Nuevo bloque que se repite", "New block that repeats") : t("Nuevo bloque de trabajo", "New work block")) : isSeries ? t("Cambiar todas las semanas", "Change every week") : t("Bloque de trabajo", "Work block");

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    if (isSeries) return run(() => saveSeries(s!.id, { title, family, activity, weekdays, time, minutes }));
    if (b) return run(() => editBlock(b.id, { title, family, activity, purpose, day, time, minutes }));
    run(() => addBlock({ title, family, activity, purpose, day, time, minutes, link, repeat: repeat ? weekdays : undefined }));
  };

  return (
    <form onSubmit={submit} className={embedded ? "wk-form dy-embed" : "wk-form"}>
      {!embedded && <div className="wk-dlg-h"><h2 id="wk-dlg-h">{heading}</h2><button type="button" className="link" onClick={close} aria-label={t("Cerrar", "Close")}>×</button></div>}
      <label>{t("¿En qué vas a trabajar?", "What will you work on?")}<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required autoFocus={dlg.mode === "add"} placeholder={t("Ej.: Activación de clientes", "E.g. Customer activation")} /></label>
      <fieldset className="wk-fams">
        <legend>{t("Familia", "Family")}{isSeries || repeat ? <span className="req-tag" aria-hidden>*</span> : null}{b?.guessed ? <span className="src"> · {t("SOLU la leyó de lo que el bloque tiene atado; cámbiala si no es", "SOLU read it from what the block is tied to; change it if it is not right")}</span> : null}</legend>
        {FAMILIES.map((f) => (
          <label key={f} className="wk-fam" data-fam={f} data-on={family === f || undefined}>
            <input type="radio" name="family" value={f} checked={family === f} onChange={() => { setFam(f); if (activityOf(activity)?.family !== f) setActivity(""); }} required={isSeries || repeat} />
            <FamIcon f={f} /> {es ? FAMILY[f].name.es : FAMILY[f].name.en}
          </label>
        ))}
      </fieldset>
      {family && <label>{t("Actividad (opcional)", "Activity (optional)")}<select value={activity} onChange={(e) => setActivity(e.target.value)}><option value="">{t("Sin precisar", "Not specified")}</option>{acts.map((a) => <option key={a.key} value={a.key}>{es ? a.es : a.en}</option>)}</select></label>}
      <div className="wk-row">
        {!isSeries && <label>{t("Día", "Day")}<input type="date" value={day} onChange={(e) => setDay(e.target.value)} required /></label>}
        <label>{t("Hora", "Hour")}<input type="time" step={900} value={time} onChange={(e) => setTime(e.target.value)} required={isSeries || repeat} /></label>
        <label>{t("Duración", "Duration")}<select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>{durations.map((m) => <option key={m} value={m}>{hm(m)}</option>)}</select></label>
      </div>
      {(isSeries || repeat) && (
        <fieldset className="wk-wd">
          <legend>{t("Se repite cada semana los", "Repeats every week on")}</legend>
          {names.map((n, k) => <label key={n} className="check"><input type="checkbox" checked={weekdays.includes(k + 1)} onChange={(e) => setWeekdays((w) => (e.target.checked ? [...w, k + 1] : w.filter((x) => x !== k + 1)))} /> {n}</label>)}
        </fieldset>
      )}
      {!isSeries && !repeat && <label>{t("¿Para qué? (opcional)", "What for? (optional)")}<input value={purpose} onChange={(e) => setPurpose(e.target.value)} maxLength={500} /></label>}
      {dlg.mode === "add" && !repeat && (
        <label>{t("Relacionado con (opcional)", "Related to (optional)")}<input value={link} onChange={(e) => setLink(e.target.value)} list="wk-links" maxLength={160} placeholder={t("Una Necesidad, un cliente o un texto corto", "A Need, a customer or a short text")} /><datalist id="wk-links">{links.map((l) => <option key={l} value={l} />)}</datalist></label>
      )}
      {dlg.mode === "add" && <label className="check"><input type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} /> {t("Repetir cada semana", "Repeat every week")}</label>}
      {b?.seriesId && <p className="src">{t("Este bloque se repite cada semana. Lo que cambies aquí vale solo para este día; para cambiarlos todos usa «Cambiar todas», en «Mi semana».", "This block repeats every week. What you change here applies to this day only; to change them all use \"Change all\", in \"My week\".")}</p>}
      <div className="wk-dlg-a">
        <button type="submit" className={embedded ? "secondary" : undefined} disabled={pending || ((isSeries || repeat) && weekdays.length === 0)}>{dlg.mode === "add" ? t("Agendar bloque", "Schedule block") : isSeries ? t("Guardar para todas", "Save for all") : t("Guardar", "Save")}</button>
        {!embedded && <button type="button" className="secondary" onClick={close}>{t("Cancelar", "Cancel")}</button>}
      </div>
    </form>
  );
}
