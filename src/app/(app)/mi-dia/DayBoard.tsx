"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import type { DayView } from "@/lib/day";
import type { WeekBlock, WeekFixed } from "@/lib/week";
import { clock, FAMILY, hm, type Family } from "@/lib/week-rules";
import { plannedVsReal, resultName } from "@/lib/day-rules";
import { placeBlock, startTimer, stopTimer, type Done } from "../mi-plan/actions";
import { BlockDialog, FamIcon, Tick, type Dlg } from "../mi-plan/BlockDialog";

// MI DÍA, «Tu día» (owner's document §16–§22): today's hours as a plain list, the way the document writes it
// (08:00–09:00 Activación clientes · 09:00–10:30 Propuesta Bimbo…). Each block starts and stops its timer and is
// finished with what changed, right on its row; «Más» opens the same window Mi semana uses. Planned and real time
// sit side by side in the same neutral ink: taking longer is something to learn from, never an alarm.

export function DayBoard({ day, lang, links, outlook }: { day: DayView; lang: "ES" | "EN"; links: string[]; outlook: { connected: boolean; error: string | null } }) {
  const es = lang === "ES";
  const t = (a: string, b: string) => (es ? a : b);
  const famShort = (f: Family | null) => (f ? (es ? FAMILY[f].short.es : FAMILY[f].short.en) : t("Sin familia", "No family"));
  const dayFmt = new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });
  const dayShort = new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { weekday: "short", day: "numeric", timeZone: "UTC" });
  const asDate = (s: string) => new Date(`${s}T00:00:00Z`);

  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [dlg, setDlg] = useState<Dlg | null>(null);
  const dref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (!msg) return; const id = setTimeout(() => setMsg(null), 8000); return () => clearTimeout(id); }, [msg]);
  useEffect(() => { const d = dref.current; if (!d) return; if (dlg && !d.open) d.showModal(); if (!dlg && d.open) d.close(); }, [dlg]);
  // «Finalizar» from «Mi cierre de hoy» opens the same window on that block.
  useEffect(() => {
    const on = (e: Event) => { const id = (e as CustomEvent<string>).detail; const b = [...day.blocks, ...day.late].find((x) => x.id === id); if (b) setDlg({ mode: "edit", block: b, panel: "close" }); };
    window.addEventListener("solu:finish", on);
    return () => window.removeEventListener("solu:finish", on);
  }, [day]);

  const calNote = (code?: string) => (code ? t(" Tu Outlook no se pudo actualizar; el bloque quedó guardado en SOLU.", " Your Outlook could not be updated; the block is saved in SOLU.") : "");
  const run = (fn: () => Promise<Done>) => {
    start(async () => {
      try {
        const r = await fn();
        if (r.msg) setMsg({ text: r.msg + calNote(r.cal), ok: r.ok });
      } catch {
        setMsg({ text: t("No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.", "It could not be saved. Check your connection and try again."), ok: false });
      }
    });
  };

  const timed = [
    ...day.blocks.filter((b) => b.start != null).map((b) => ({ kind: "b" as const, b, start: b.start!, key: b.id })),
    ...day.fixed.filter((f) => f.start != null).map((f) => ({ kind: "f" as const, f, start: f.start!, key: f.key })),
  ].sort((a, b) => a.start - b.start);
  const noHour = day.blocks.filter((b) => b.start == null);
  const allDay = day.fixed.filter((f) => f.start == null);
  // «Ahora» sits before the first thing that has not started yet.
  const nowAt = day.nowMin == null ? -1 : timed.findIndex((x) => x.start > day.nowMin!);
  const nowRow = day.nowMin != null && timed.length > 0 ? (nowAt < 0 ? timed.length : nowAt) : -1;
  const half = day.nowMin == null ? null : Math.ceil((day.nowMin + 1) / 30) * 30;
  const nextSlot = half != null && half >= 6 * 60 && half <= 19 * 60 ? clock(half) : "";
  const all = [...day.blocks, ...day.late];
  const runningHere = day.running ? all.find((b) => b.id === day.running!.id) ?? null : null;
  const fixedKind = (f: WeekFixed) => (f.kind === "outlook" ? t("Reunión · Outlook", "Meeting · Outlook") : f.kind === "project" ? t("Fecha de proyecto", "Project date") : t("Visita planeada", "Planned visit"));

  // A plain function, not a component, so a row keeps its place while the list refreshes.
  const blockRow = (b: WeekBlock, when: React.ReactNode, late = false) => (
    <li key={b.id} className="dy-row" data-fam={b.family ?? "NONE"} data-done={b.done || undefined} data-run={(b.timerAt && !b.done) || undefined}>
      <span className="dy-time">{when}</span>
      <span className="dy-main">
        <b><FamIcon f={b.family} /> {b.done ? "✓ " : ""}{b.title}</b>
        <small>{[famShort(b.family), b.dealCode ?? b.refLabel, b.account, b.seriesId ? t("cada semana", "weekly") : ""].filter(Boolean).join(" · ")}</small>
        <small className="dy-pvr">{plannedVsReal(b.unplanned ? null : b.minutes, b.real, es)}{b.done && b.result ? ` · ${resultName(b.result, es)}` : ""}</small>
      </span>
      <span className="dy-btns">
        {!b.done && (b.timerAt
          ? <button type="button" className="sm" disabled={pending} onClick={() => run(() => stopTimer(b.id))}>■ {t("Detener", "Stop")} <Tick since={b.timerAt} es={es} /></button>
          : <button type="button" className="sm" disabled={pending} onClick={() => run(() => startTimer(b.id))}>▶ {t("Iniciar", "Start")}</button>)}
        {b.session && <Link className="btn sm secondary" href="/mi-plan/prospeccion">{t("Abrir la sesión", "Open the session")}</Link>}
        {!b.done && late && <button type="button" className="sm secondary" disabled={pending} onClick={() => run(() => placeBlock(b.id, day.date, null, b.minutes))}>{t("Pasar a hoy", "Bring to today")}</button>}
        {!b.done && <button type="button" className="sm secondary" onClick={() => setDlg({ mode: "edit", block: b, panel: "close" })}>{t("Finalizar", "Finish")}</button>}
        <button type="button" className="sm secondary" onClick={() => setDlg({ mode: "edit", block: b })} aria-label={t(`Más acciones de «${b.title}»`, `More actions for "${b.title}"`)}>{t("Más", "More")}</button>
      </span>
    </li>
  );
  const fixedRow = (f: WeekFixed, when: React.ReactNode) => (
    <li key={f.key} className="dy-row dy-fx">
      <span className="dy-time">{when}</span>
      <span className="dy-main"><b>{f.title}</b><small>{fixedKind(f)}</small></span>
      <span className="dy-btns">{f.href && <a className="btn sm secondary" href={f.href} target={f.kind === "outlook" ? "_blank" : undefined} rel="noreferrer">{t("Abrir", "Open")}</a>}</span>
    </li>
  );
  const span = (s: number, minutes: number) => <>{clock(s)}<small>–{clock(s + minutes)}</small></>;
  const nowLine = <li key="now" className="dy-now" aria-label={t("Ahora", "Now")}><span>{t("Ahora", "Now")} {day.nowMin != null ? clock(day.nowMin) : ""}</span></li>;

  return (
    <section className="mblock dy" data-zone="plan" aria-labelledby="h-dia" id="tu-dia" data-busy={pending || undefined}>
      <div className="bhead">
        <b id="h-dia">{t("TU DÍA", "YOUR DAY")}</b>
        <span>{dayFmt.format(asDate(day.date))} · {t(`${plannedVsReal(day.planned, day.real, es)} · disponible ${hm(day.available)}`, `${plannedVsReal(day.planned, day.real, es)} · available ${hm(day.available)}`)}</span>
        <span className="grow" />
        <Link href="/mi-plan" className="small">{t("Ver semana", "See week")}</Link>
        <button type="button" className="sm" onClick={() => setDlg({ mode: "voice" })}>🎙 {t("Registrar por voz", "Log by voice")}</button>
        <button type="button" className="sm secondary" onClick={() => setDlg({ mode: "add", day: day.date, time: nextSlot, family: null, repeat: false })}>{t("+ Bloque", "+ Block")}</button>
      </div>

      {day.running && (
        <p className="dy-run" role="status">
          <span className="dy-run-dot" aria-hidden />
          <span>{t("Cronómetro en marcha", "Timer running")}: <b>{day.running.title}</b> · <Tick since={day.running.timerAt} es={es} /></span>
          <button type="button" className="sm secondary" disabled={pending} onClick={() => run(() => stopTimer(day.running!.id))}>■ {t("Detener", "Stop")}</button>
          {runningHere && <button type="button" className="sm secondary" onClick={() => setDlg({ mode: "edit", block: runningHere, panel: "voice" })}>🎙 {t("Registrar por voz", "Log by voice")}</button>}
          {runningHere && <button type="button" className="sm secondary" onClick={() => setDlg({ mode: "edit", block: runningHere, panel: "close" })}>{t("Finalizar", "Finish")}</button>}
        </p>
      )}
      {day.off && <p className="src">{day.off === "holiday" ? t("Hoy es festivo: SOLU no cuenta jornada.", "Today is a holiday: SOLU counts no working time.") : day.off === "absence" ? t("Hoy tienes una ausencia aprobada: SOLU no cuenta jornada.", "You have an approved absence today: SOLU counts no working time.") : t("Hoy es fin de semana: SOLU no cuenta jornada.", "Today is the weekend: SOLU counts no working time.")}</p>}
      {day.trip && <p className="src">{t(`Hoy estás de viaje: ${day.trip}.`, `You are travelling today: ${day.trip}.`)}</p>}
      {allDay.length > 0 && <p className="src dy-allday">{t("Todo el día", "All day")}: {allDay.map((f, k) => <span key={f.key}>{k ? " · " : ""}{f.href ? <Link href={f.href}>{f.title}</Link> : f.title}</span>)}</p>}

      {timed.length + noHour.length === 0 ? (
        <p className="quiet-p">{t("Aún no hay bloques para hoy. Crea uno con «+ Bloque», o usa «Agendar» en uno de tus asuntos de arriba.", "No blocks for today yet. Create one with \"+ Block\", or use \"Schedule\" on one of your matters above.")}</p>
      ) : (
        <ol className="dy-list">
          {timed.flatMap((x, k) => [k === nowRow ? nowLine : null, x.kind === "b" ? blockRow(x.b, span(x.start, x.b.minutes)) : fixedRow(x.f, span(x.start, x.f.minutes))])}
          {nowRow === timed.length ? nowLine : null}
          {noHour.map((b) => blockRow(b, <small>{t("sin hora", "no hour")}</small>))}
        </ol>
      )}

      {day.late.length > 0 && (
        <details className="dy-late" open>
          <summary>{t(`De días anteriores, sin cerrar (${day.late.length})`, `From earlier days, still open (${day.late.length})`)}</summary>
          <p className="src">{t("Nada se mueve solo: pásalo a hoy, ciérralo con lo que cambió o reprográmalo desde «Más».", "Nothing moves by itself: bring it to today, close it with what changed, or reschedule it from \"More\".")}</p>
          <ol className="dy-list">{day.late.map((b) => blockRow(b, <small>{dayShort.format(asDate(b.day))}</small>, true))}</ol>
        </details>
      )}

      {day.tomorrow && day.tomorrow.blocks.length + day.tomorrow.fixed.length > 0 && (
        <details className="dy-tom">
          <summary>{t(`Mañana, ${dayShort.format(asDate(day.tomorrow.date))}: ${day.tomorrow.blocks.length} ${day.tomorrow.blocks.length === 1 ? "bloque" : "bloques"}${day.tomorrow.fixed.length ? ` y ${day.tomorrow.fixed.length} ${day.tomorrow.fixed.length === 1 ? "compromiso fijo" : "compromisos fijos"}` : ""}`, `Tomorrow, ${dayShort.format(asDate(day.tomorrow.date))}: ${day.tomorrow.blocks.length} ${day.tomorrow.blocks.length === 1 ? "block" : "blocks"}${day.tomorrow.fixed.length ? ` and ${day.tomorrow.fixed.length} fixed ${day.tomorrow.fixed.length === 1 ? "commitment" : "commitments"}` : ""}`)}</summary>
          <ul className="dy-tom-l">
            {[...day.tomorrow.blocks.map((b) => ({ key: b.id, start: b.start, minutes: b.minutes, title: b.title, fam: (b.family ?? "NONE") as string })), ...day.tomorrow.fixed.map((f) => ({ key: f.key, start: f.start, minutes: f.minutes, title: f.title, fam: "" }))]
              .sort((a, b) => (a.start ?? 1e9) - (b.start ?? 1e9))
              .map((x) => <li key={x.key}><span className="dy-time">{x.start == null ? <small>{t("sin hora", "no hour")}</small> : span(x.start, x.minutes)}</span>{x.fam ? <i className="wk-dot" data-fam={x.fam} /> : <i className="wk-dot wk-dot-fx" />}<span>{x.title}</span></li>)}
          </ul>
        </details>
      )}

      {!outlook.connected && <Link href="/profile#outlook" className="small">{t("Conectar Outlook para ver tus reuniones aquí", "Connect Outlook to see your meetings here")}</Link>}
      {outlook.connected && outlook.error && <Link href="/profile#outlook" className="small warn">{t("Outlook no respondió: tus reuniones no aparecen por ahora", "Outlook did not respond: your meetings are not shown for now")}</Link>}
      <p className="src">{t("El tiempo real lo dices tú: con «Iniciar» y «Detener», diciéndolo con «Registrar por voz», o a mano al finalizar o en «Registrar avance». Sirve para planear mejor; no se usa para medir a nadie.", "Real time is what you say it is: with \"Start\" and \"Stop\", saying it with \"Log by voice\", or by hand when finishing or in \"Log progress\". It is for planning better; it is not used to measure anyone.")}</p>

      <dialog ref={dref} className="wk-dlg" aria-labelledby="wk-dlg-h" onClose={() => setDlg(null)} onCancel={(e) => e.preventDefault()}>
        {dlg && <BlockDialog key={dlg.mode === "edit" ? `${dlg.block.id}-${dlg.panel ?? ""}` : dlg.mode === "series" ? dlg.s.id : dlg.mode === "voice" ? "voice" : `add-${dlg.day}-${dlg.time}`} dlg={dlg} start={day.weekStart} people={day.people} es={es} links={links} pending={pending} close={() => setDlg(null)} run={(fn) => { setDlg(null); run(fn); }} />}
      </dialog>
      <div className="wk-toast" role="status" aria-live="polite" data-ok={msg ? (msg.ok ? "1" : "0") : undefined}>{msg?.text}</div>
    </section>
  );
}
