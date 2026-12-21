"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import type { Week, WeekBlock, WeekSeriesRow } from "@/lib/week";
import { ACTIVITIES, activityLabel, activityOf, BLOCK_MAX, BLOCK_MIN, clock, DAY_START_MIN, FAMILIES, FAMILY, hm, layoutDay, overloadText, SNAP, SUGGEST_FIRST, weekdaysText, type Family, type Suggestion } from "@/lib/week-rules";
import { addBlock, delegateBlock, delegateSuggestion, editBlock, finishBlock, markSuggestion, placeBlock, removeBlock, reserveTop, saveSeries, scheduleDue, scheduleSuggestion, setSeries, toNextWeek, unmarkSuggestion, type Done } from "./actions";

// MI SEMANA, the part the person works with: the week by hours with its blocks (drag to move, pull the lower edge
// to change the duration, click to open), what SOLU suggests under the five questions, Mis Top 5 and the blocks
// that repeat. Everything that can be dragged can also be done with a button and a small form.

const HOUR = 48; // pixels per hour
const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];
type Spot = { day: string; start: number | null };
type Ghost = Spot & { id: string; minutes: number; label: string; fam: Family | null; x: number; y: number; floating: boolean };
type Dlg = { mode: "add"; day: string; time: string; family: Family | null; repeat: boolean } | { mode: "edit"; block: WeekBlock } | { mode: "series"; s: WeekSeriesRow };
type Sug = Week["suggestions"][number];

export function FamIcon({ f }: { f: Family | null }) {
  const p = { width: 12, height: 12, viewBox: "0 0 12 12", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  if (f === "FUTURO") return <svg {...p}><path d="M2 10 10 2M5 2h5v5" /></svg>;
  if (f === "CONVERTIR") return <svg {...p}><circle cx="6" cy="6" r="4.2" /><circle cx="6" cy="6" r="1.2" fill="currentColor" /></svg>;
  if (f === "CUMPLIR") return <svg {...p}><path d="M1.5 4 6 1.8 10.5 4v4L6 10.2 1.5 8zM1.5 4 6 6.2 10.5 4M6 6.2v4" /></svg>;
  if (f === "CAJA") return <svg {...p}><circle cx="6" cy="6" r="4.4" /><path d="M7.4 4.6c-.9-.8-2.8-.5-2.8.6 0 1.3 2.8.6 2.8 1.9 0 1.1-2 1.3-2.9.4M6 3.3v5.4" /></svg>;
  if (f === "RECURSOS") return <svg {...p}><path d="M1.5 3.5h9M1.5 6h9M1.5 8.5h9" /><circle cx="4" cy="3.5" r="1.1" fill="var(--surface)" /><circle cx="8" cy="6" r="1.1" fill="var(--surface)" /><circle cx="5" cy="8.5" r="1.1" fill="var(--surface)" /></svg>;
  return <svg {...p}><circle cx="6" cy="6" r="4.2" strokeDasharray="2 2" /></svg>;
}

export function WeekBoard({ week, lang, links }: { week: Week; lang: "ES" | "EN"; links: string[] }) {
  const es = lang === "ES";
  const t = (a: string, b: string) => (es ? a : b);
  const fam = (f: Family | null) => (f ? (es ? FAMILY[f].name.es : FAMILY[f].name.en) : t("Sin familia", "No family"));
  const famShort = (f: Family | null) => (f ? (es ? FAMILY[f].short.es : FAMILY[f].short.en) : t("Sin familia", "No family"));
  const dayFmt = new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { weekday: "short", day: "numeric", timeZone: "UTC" });
  const dayLong = new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });
  const asDate = (s: string) => new Date(`${s}T00:00:00Z`);
  const usd = (n: number | null) => (n == null ? "—" : `US$ ${new Intl.NumberFormat(es ? "es-CO" : "en-US", { maximumFractionDigits: 0 }).format(n)}`);

  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [local, setLocal] = useState<Record<string, { day: string; start: number | null; minutes: number }>>({});
  const [ghost, setGhostState] = useState<Ghost | null>(null);
  const [dlg, setDlg] = useState<Dlg | null>(null);
  const [openSug, setOpenSug] = useState<{ key: string; what: "snooze" | "delegate" } | null>(null);
  const [more, setMore] = useState<Record<string, boolean>>({});
  const ghostRef = useRef<Ghost | null>(null);
  const drag = useRef<null | { kind: "move" | "resize" | "sug"; id: string; minutes: number; grab: number; x0: number; y0: number; moved: boolean; day0: string; start0: number | null; label: string; fam: Family | null }>(null);
  const dref = useRef<HTMLDialogElement>(null);
  const setGhost = (g: Ghost | null) => { ghostRef.current = g; setGhostState(g); };

  useEffect(() => { setLocal({}); }, [week]);
  useEffect(() => { if (!msg) return; const id = setTimeout(() => setMsg(null), 7000); return () => clearTimeout(id); }, [msg]);
  useEffect(() => { const d = dref.current; if (!d) return; if (dlg && !d.open) d.showModal(); if (!dlg && d.open) d.close(); }, [dlg]);

  const calNote = (code?: string) => (code ? t(" Tu Outlook no se pudo actualizar; el bloque quedó guardado en SOLU.", " Your Outlook could not be updated; the block is saved in SOLU.") : "");
  const run = (fn: () => Promise<Done>, optimistic?: () => void) => {
    optimistic?.();
    start(async () => {
      try {
        const r = await fn();
        if (r.msg) setMsg({ text: r.msg + calNote(r.cal), ok: r.ok });
        if (!r.ok) setLocal({});
      } catch {
        setLocal({});
        setMsg({ text: t("No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.", "It could not be saved. Check your connection and try again."), ok: false });
      }
    });
  };

  const blocks = week.blocks.map((b) => (local[b.id] ? { ...b, ...local[b.id] } : b));
  const days = week.days.filter((d) => week.showWeekend || d.off !== "weekend");
  const height = ((week.toMin - week.fromMin) / 60) * HOUR;
  const y = (min: number) => ((min - week.fromMin) / 60) * HOUR;
  const hours: number[] = [];
  for (let m = week.fromMin; m < week.toMin; m += 60) hours.push(m);

  // ---------- Dragging ----------
  const spotAt = (x: number, yy: number, minutes: number, grab: number): Spot | null => {
    const el = document.elementsFromPoint(x, yy).find((e) => (e as HTMLElement).dataset?.wkDay) as HTMLElement | undefined;
    if (!el) return null;
    const day = el.dataset.wkDay!;
    if (el.dataset.wkZone === "day") return { day, start: null };
    const r = el.getBoundingClientRect();
    const raw = week.fromMin + ((yy - r.top) / HOUR) * 60 - grab;
    return { day, start: Math.max(0, Math.min(24 * 60 - minutes, Math.round(raw / SNAP) * SNAP)) };
  };
  const down = (e: React.PointerEvent<HTMLElement>, kind: "move" | "resize" | "sug", o: { id: string; minutes: number; day: string; start: number | null; label: string; fam: Family | null }) => {
    if (e.button !== 0 || pending) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const box = (kind === "resize" ? e.currentTarget.parentElement! : e.currentTarget).getBoundingClientRect();
    drag.current = { kind, id: o.id, minutes: o.minutes, grab: kind === "move" && o.start != null ? ((e.clientY - box.top) / HOUR) * 60 : 0, x0: e.clientX, y0: e.clientY, moved: false, day0: o.day, start0: o.start, label: o.label, fam: o.fam };
    if (kind !== "move") e.stopPropagation();
  };
  const moveTo = (e: React.PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 5) return;
    d.moved = true;
    const base = { id: d.id, label: d.label, fam: d.fam, x: e.clientX, y: e.clientY };
    if (d.kind === "resize") {
      const minutes = Math.max(BLOCK_MIN, Math.min(BLOCK_MAX, Math.round((d.minutes + ((e.clientY - d.y0) / HOUR) * 60) / SNAP) * SNAP));
      setGhost({ ...base, day: d.day0, start: d.start0, minutes, floating: false });
      return;
    }
    const spot = spotAt(e.clientX, e.clientY, d.minutes, d.grab);
    setGhost(spot ? { ...base, ...spot, minutes: d.minutes, floating: d.kind === "sug" } : { ...base, day: "", start: null, minutes: d.minutes, floating: true });
  };
  const up = (onClick?: () => void) => {
    const d = drag.current, g = ghostRef.current;
    drag.current = null;
    setGhost(null);
    if (!d) return;
    if (!d.moved) { if (d.kind === "move") onClick?.(); return; }
    if (!g || !g.day) return;
    if (d.kind === "sug") {
      if (g.start == null) { setMsg({ text: t("Suéltala sobre una hora del día para agendarla.", "Drop it on an hour of the day to schedule it."), ok: false }); return; }
      const at = { day: g.day, start: g.start };
      run(() => scheduleSuggestion(d.id, week.start, at));
      return;
    }
    if (g.day === d.day0 && g.start === d.start0 && g.minutes === d.minutes) return;
    run(() => placeBlock(d.id, g.day, g.start, g.minutes), () => setLocal((l) => ({ ...l, [d.id]: { day: g.day, start: g.start, minutes: g.minutes } })));
  };
  const cancel = () => { drag.current = null; setGhost(null); };

  const openAdd = (day: string, time = "", family: Family | null = null, repeat = false) => setDlg({ mode: "add", day, time, family, repeat });
  const firstOpenDay = (week.days.find((d) => !d.past && d.workday > 0) ?? week.days.find((d) => !d.past) ?? week.days[0]).day;

  // ---------- Overload (document §12): a figure and exits, never a block ----------
  const movable = blocks.filter((b) => !b.done && !week.days.find((d) => d.day === b.day)?.past).sort((a, b) => (b.due ?? "9999").localeCompare(a.due ?? "9999") || b.minutes - a.minutes).slice(0, 6);

  const groups: { key: string; f: Family | null; title: string; items: Sug[] }[] = [
    ...FAMILIES.map((f) => ({ key: f, f: f as Family | null, title: es ? FAMILY[f].ask.es : FAMILY[f].ask.en, items: week.suggestions.filter((s) => !s.none && s.family === f) })),
    { key: "NONE", f: null, title: t("Otros pendientes sin tiempo reservado", "Other to-dos with no time reserved"), items: week.suggestions.filter((s) => s.none) },
  ];
  const dueCount = week.suggestions.filter((s) => s.in != null).length;
  const nextMonday = (() => { const d = asDate(week.end); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); })();

  // A plain function, not a component: the card must stay the same element while it is being dragged.
  const sugCard = (s: Sug) => {
    const open = openSug?.key === s.key ? openSug.what : null;
    return (
      <li key={s.key} className="wk-sug" data-tone={s.tone} data-fam={s.none ? "NONE" : s.family}>
        <div className="wk-sug-h" onPointerDown={(e) => down(e, "sug", { id: s.key, minutes: s.minutes, day: "", start: null, label: s.title, fam: s.none ? null : s.family })} onPointerMove={moveTo} onPointerUp={() => up()} onPointerCancel={cancel} onLostPointerCapture={cancel} title={t("Arrástrala a una hora de la semana", "Drag it to an hour of the week")}>
          <span className="wk-grip" aria-hidden>⋮⋮</span>
          <b>{s.title}</b>
          <span className="val small">{hm(s.minutes)}</span>
        </div>
        <p className="small">{s.detail}</p>
        {(s.tone !== "info" || s.code || s.from) && (
          <div className="wk-sug-m">
            {s.tone === "risk" ? <span className="sig risk">{t("En riesgo", "At risk")}</span> : s.tone === "attn" ? <span className="sig attn">{t("Por cuidar", "Needs care")}</span> : null}
            <span className="src">{[s.code, s.from ? t(`Te la pasó ${s.from}`, `From ${s.from}`) : ""].filter(Boolean).join(" · ")}</span>
          </div>
        )}
        <div className="wk-sug-a">
          <button type="button" className="sm" disabled={pending} onClick={() => run(() => scheduleSuggestion(s.key, week.start))}>{t("Agendar", "Schedule")}</button>
          <Link className="btn sm secondary" href={s.href}>{t("Resolver ahora", "Solve now")}</Link>
        </div>
        <div className="wk-sug-x">
          <button type="button" className="link small" aria-expanded={open === "snooze"} onClick={() => setOpenSug(open === "snooze" ? null : { key: s.key, what: "snooze" })}>{t("Posponer", "Postpone")}</button>
          <button type="button" className="link small" aria-expanded={open === "delegate"} onClick={() => setOpenSug(open === "delegate" ? null : { key: s.key, what: "delegate" })}>{t("Delegar", "Delegate")}</button>
          <button type="button" className="link small" disabled={pending} onClick={() => run(() => markSuggestion(s.key, "DISMISSED", s.tone))}>{t("No requiere acción", "No action needed")}</button>
        </div>
        {open === "snooze" && (
          <form className="wk-inline" onSubmit={(e) => { e.preventDefault(); const until = String(new FormData(e.currentTarget).get("until") ?? ""); setOpenSug(null); run(() => markSuggestion(s.key, "SNOOZED", s.tone, until)); }}>
            <label>{t("Vuelve a aparecer el", "It comes back on")}<input type="date" name="until" defaultValue={nextMonday} required /></label>
            <button type="submit" className="sm secondary">{t("Posponer hasta ese día", "Postpone until that day")}</button>
          </form>
        )}
        {open === "delegate" && (
          <form className="wk-inline" onSubmit={(e) => { e.preventDefault(); const to = String(new FormData(e.currentTarget).get("to") ?? ""); setOpenSug(null); run(() => delegateSuggestion(s.key, week.start, to)); }}>
            <label>{t("Pasársela a", "Hand it to")}<select name="to" required defaultValue=""><option value="" disabled>{t("Elige una persona", "Choose a person")}</option>{week.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <button type="submit" className="sm secondary">{t("Pasar", "Hand over")}</button>
          </form>
        )}
      </li>
    );
  };

  return (
    <div className="wk" data-busy={pending || undefined}>
      {week.load.over > 0 ? (
        <section className="wk-over" role="status">
          <p><b>{overloadText(week.load, es)}</b> {t("No pasa nada: es mejor verlo ahora que el viernes. ¿Qué puede cambiar?", "That is fine: better to see it now than on Friday. What can change?")}</p>
          <ul>
            {movable.map((b) => (
              <li key={b.id}>
                <span className="wk-over-t"><i className="wk-dot" data-fam={b.family ?? "NONE"} />{b.title} <span className="src">{dayFmt.format(asDate(b.day))} · {hm(b.minutes)}</span></span>
                {!b.seriesId && <button type="button" className="sm secondary" disabled={pending} onClick={() => run(() => toNextWeek(b.id))}>{t("Llevar a la próxima semana", "Move to next week")}</button>}
                {b.minutes >= 30 && <button type="button" className="sm secondary" disabled={pending} onClick={() => run(() => placeBlock(b.id, b.day, b.start, Math.max(BLOCK_MIN, Math.round(b.minutes / 2 / SNAP) * SNAP)))}>{t("Acortar a la mitad", "Cut in half")}</button>}
                <button type="button" className="sm secondary" onClick={() => setDlg({ mode: "edit", block: b })}>{t("Reprogramar o delegar", "Reschedule or delegate")}</button>
              </li>
            ))}
          </ul>
          <p className="src">{t("SOLU ordena primero lo que puede esperar: lo que no tiene fecha o la tiene más lejos. Nada se mueve solo.", "SOLU lists first what can wait: what has no date or a later one. Nothing moves by itself.")}</p>
        </section>
      ) : week.load.reserveUsed > 0 ? (
        <p className="note wk-soft" role="status">{t(`Tus bloques ya usan ${hm(week.load.reserveUsed)} de tu reserva para urgencias. Si esta semana llega una urgencia, tendrá menos espacio.`, `Your blocks already use ${hm(week.load.reserveUsed)} of your reserve for urgencies. If an urgency arrives this week, it will have less room.`)}</p>
      ) : null}


      {week.top5.length > 0 && (
        <nav className="wk-topline" aria-label={t("Mis Top 5", "My Top 5")}>
          <b>{t("Mis Top 5", "My Top 5")}</b>
          <ol>
            {week.top5.map((c, i) => (
              <li key={c.dealId}>
                <a href={`#top-${c.dealId}`} data-fam={c.family} data-has={c.reserved ? "" : undefined} title={`${c.account} · ${c.code}`}>
                  <span className="wk-n">{i + 1}</span>
                  <span className="wk-clip1">{c.account}</span>
                  <span className="wk-has">{c.reserved ? `✓ ${hm(c.reserved)}` : t("sin tiempo", "no time")}</span>
                </a>
              </li>
            ))}
          </ol>
          <a className="small" href="#wk-top-h">{t("Ver y reservar", "See and reserve")}</a>
        </nav>
      )}

      <div className="wk-main">
        <div className="wk-left">
        <section className="wk-cal" aria-label={t("Semana por horas", "Week by hours")}>
          <div className="wk-sec-h">
            <h2>{t("Tu semana por horas", "Your week by hours")}</h2>
            <span className="src">{t("Arrastra un bloque para moverlo; tira de su borde inferior para cambiar cuánto dura; haz clic en un espacio vacío para crear uno.", "Drag a block to move it; pull its lower edge to change how long it lasts; click an empty space to create one.")}</span>
            <span className="grow" />
            <button type="button" className="sm" onClick={() => openAdd(firstOpenDay)}>{t("+ Bloque", "+ Block")}</button>
          </div>
          <div className="wk-scroll">
            <div className="wk-grid" style={{ "--cols": days.length } as React.CSSProperties}>
              <div className="wk-corner" />
              {days.map((d) => (
                <div key={d.day} className="wk-dh" data-today={d.today || undefined} data-off={d.off ?? undefined}>
                  <b>{dayFmt.format(asDate(d.day))}</b>
                  {d.off ? <span className="src">{d.off === "holiday" ? t("Festivo", "Holiday") : d.off === "absence" ? t("Ausencia aprobada", "Approved absence") : t("Fin de semana", "Weekend")}</span>
                    : <span className="src" data-over={d.scheduled > d.available || undefined} title={t("Programado / disponible ese día", "Scheduled / available that day")}>{hm(d.scheduled)} / {hm(d.available)}</span>}
                  {d.trip && <span className="src">{t(`Viaje: ${d.trip}`, `Trip: ${d.trip}`)}</span>}
                </div>
              ))}

              <div className="wk-gut wk-gut-day"><span>{t("Sin hora", "No hour")}</span></div>
              {days.map((d) => (
                <div key={d.day} className="wk-allday" data-wk-day={d.day} data-wk-zone="day" data-drop={ghost && !ghost.floating && ghost.day === d.day && ghost.start == null ? "" : undefined}>
                  {week.fixed.filter((f) => f.day === d.day && f.start == null).map((f) => (f.href ? <Link key={f.key} href={f.href} className="wk-chip wk-fx" title={f.title}>{f.title}</Link> : <span key={f.key} className="wk-chip wk-fx" title={f.title}>{f.title}</span>))}
                  {blocks.filter((b) => b.day === d.day && b.start == null).map((b) => (
                    <button key={b.id} type="button" className="wk-chip wk-b" data-fam={b.family ?? "NONE"} data-done={b.done || undefined} data-drag={ghost?.id === b.id || undefined} title={`${b.title} · ${hm(b.minutes)} · ${fam(b.family)}`}
                      onPointerDown={(e) => !b.done && down(e, "move", { id: b.id, minutes: b.minutes, day: b.day, start: null, label: b.title, fam: b.family })} onPointerMove={moveTo} onPointerUp={() => up(() => setDlg({ mode: "edit", block: b }))} onPointerCancel={cancel} onLostPointerCapture={cancel}
                      onClick={(e) => { if (b.done || e.detail === 0) setDlg({ mode: "edit", block: b }); }}>
                      <FamIcon f={b.family} /><span>{b.title}</span><i className="val">{hm(b.minutes)}</i>
                    </button>
                  ))}
                </div>
              ))}

              <div className="wk-gut" style={{ height }}>{hours.map((m) => <span key={m} style={{ top: y(m) }}>{clock(m)}</span>)}</div>
              {days.map((d) => {
                const key = d.day;
                const items = layoutDay([
                  ...blocks.filter((b) => b.day === key && b.start != null).map((b) => ({ kind: "b" as const, b, start: b.start!, minutes: b.minutes })),
                  ...week.fixed.filter((f) => f.day === key && f.start != null).map((f) => ({ kind: "f" as const, f, start: f.start!, minutes: f.minutes })),
                ]);
                const end = DAY_START_MIN + d.workday;
                return (
                  <div key={key} className="wk-col" data-wk-day={key} data-today={d.today || undefined} data-off={d.off ?? undefined} style={{ height, backgroundSize: `100% ${HOUR}px` }}
                    onClick={(e) => { if (e.target !== e.currentTarget) return; const r = e.currentTarget.getBoundingClientRect(); const m = week.fromMin + ((e.clientY - r.top) / HOUR) * 60; openAdd(key, clock(Math.max(0, Math.floor(m / 30) * 30))); }}>
                    {d.workday > 0 ? <>
                      {DAY_START_MIN > week.fromMin && <i className="wk-out" style={{ top: 0, height: y(DAY_START_MIN) }} />}
                      {end < week.toMin && <i className="wk-out" style={{ top: y(end), height: height - y(end) }} />}
                    </> : <i className="wk-out" style={{ top: 0, height }} />}
                    {d.today && week.nowMin != null && week.nowMin >= week.fromMin && week.nowMin <= week.toMin && <i className="wk-now" style={{ top: y(week.nowMin) }} />}
                    {items.map((it) => {
                      const pos = { top: y(it.start) + 1, height: Math.max(16, (it.minutes / 60) * HOUR - 2), left: `calc(${(it.col / it.cols) * 100}% + 2px)`, width: `calc(${100 / it.cols}% - 4px)` };
                      if (it.kind === "f") {
                        const inner = <><span className="wk-b-t">{it.f.title}</span><span className="wk-b-m">{clock(it.start)}–{clock(it.start + it.minutes)} · {it.f.kind === "outlook" ? "Outlook" : t("Proyecto", "Project")}</span></>;
                        return it.f.href ? <a key={it.f.key} className="wk-blk wk-fx" style={pos} href={it.f.href} target={it.f.kind === "outlook" ? "_blank" : undefined} rel="noreferrer" title={it.f.title} data-size={it.minutes < 45 ? "s" : "m"}>{inner}</a> : <div key={it.f.key} className="wk-blk wk-fx" style={pos} title={it.f.title} data-size={it.minutes < 45 ? "s" : "m"}>{inner}</div>;
                      }
                      const b = it.b;
                      return (
                        <div key={b.id} className="wk-blk wk-b" style={pos} data-fam={b.family ?? "NONE"} data-done={b.done || undefined} data-drag={ghost?.id === b.id || undefined} data-size={b.minutes < 45 ? "s" : b.minutes < 90 ? "m" : "l"}>
                          <button type="button" className="wk-b-main" title={`${b.title} · ${clock(b.start!)}–${clock(b.start! + b.minutes)} · ${fam(b.family)}`}
                            onPointerDown={(e) => !b.done && down(e, "move", { id: b.id, minutes: b.minutes, day: b.day, start: b.start, label: b.title, fam: b.family })} onPointerMove={moveTo} onPointerUp={() => up(() => setDlg({ mode: "edit", block: b }))} onPointerCancel={cancel} onLostPointerCapture={cancel}
                            onClick={(e) => { if (b.done || e.detail === 0) setDlg({ mode: "edit", block: b }); }}>
                            <span className="wk-b-t"><FamIcon f={b.family} />{b.done ? "✓ " : ""}{b.title}</span>
                            <span className="wk-b-m">{clock(b.start!)}–{clock(b.start! + b.minutes)} · {famShort(b.family)}{b.seriesId ? ` · ${t("cada semana", "weekly")}` : ""}</span>
                            {(b.account || b.dealCode || b.refLabel) && <span className="wk-b-m">{[b.dealCode ?? b.refLabel, b.account].filter(Boolean).join(" · ")}</span>}
                          </button>
                          {!b.done && <span className="wk-b-rs" aria-hidden onPointerDown={(e) => down(e, "resize", { id: b.id, minutes: b.minutes, day: b.day, start: b.start, label: b.title, fam: b.family })} onPointerMove={moveTo} onPointerUp={() => up()} onPointerCancel={cancel} onLostPointerCapture={cancel} />}
                        </div>
                      );
                    })}
                    {ghost && ghost.day === key && ghost.start != null && (
                      <div className="wk-blk wk-ghost" data-fam={ghost.fam ?? "NONE"} style={{ top: y(ghost.start) + 1, height: Math.max(16, (ghost.minutes / 60) * HOUR - 2), left: 2, right: 2 }}>
                        <span className="wk-b-t">{ghost.label}</span><span className="wk-b-m">{clock(ghost.start)}–{clock(ghost.start + ghost.minutes)}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          <ul className="wk-legend" aria-label={t("Familias de trabajo", "Families of work")}>
            {FAMILIES.map((f) => <li key={f}><i className="wk-dot" data-fam={f} /><FamIcon f={f} /> {fam(f)}</li>)}
            <li><i className="wk-dot wk-dot-fx" /> {t("Reunión o compromiso fijo", "Meeting or fixed commitment")}</li>
          </ul>
        </section>

      {week.top5.length > 0 && (
        <section className="wk-top" aria-labelledby="wk-top-h">
          <div className="wk-sec-h"><h2 id="wk-top-h">{t("Mis Top 5", "My Top 5")}</h2><span className="src">{t("tus negocios abiertos con más Eságara", "your open deals with the most Eságara")}</span><span className="grow" /><Link className="small" href="/comercial/foco">{t("Ver el foco completo", "See the full focus")}</Link></div>
          <ol className="wk-top-l">
            {week.top5.map((c) => (
              <li key={c.dealId} id={`top-${c.dealId}`} className="wk-card" data-fam={c.family}>
                <div className="wk-card-h"><Link href={`/deals/${c.dealId}`}><b>{c.account}</b></Link><span className="src">{c.code}</span></div>
                <p className="small wk-clip" title={c.solution}>{c.solution}</p>
                <dl>
                  <div><dt>{t("Venta potencial", "Potential sale")}</dt><dd className="val">{usd(c.sale)}</dd></div>
                  <div><dt>{t("Eságara potencial", "Potential Eságara")}</dt><dd className="val">{usd(c.esagara)}{c.pct != null ? ` · ${Math.round(c.pct)} %` : ""}</dd></div>
                </dl>
                <p className="small">{c.position}</p>
                {c.nextMove ? <p className="small">{t("Próximo movimiento", "Next move")}: <b>{c.nextMove}</b>{c.nextMoveDate ? ` · ${dayFmt.format(asDate(c.nextMoveDate))}` : ""}</p> : /próximo paso|next step/i.test(c.risk ?? "") ? null : <p className="small muted">{t("Sin próximo movimiento definido", "No next move defined")}</p>}
                {c.risk && <p className="small"><span className="sig attn">{t("Riesgo", "Risk")}</span> {c.risk}</p>}
                <p className="src">{c.reserved ? t(`Esta semana ya tiene ${hm(c.reserved)} reservados.`, `This week it already has ${hm(c.reserved)} reserved.`) : t("Aún no tiene tiempo reservado esta semana.", "It has no time reserved this week yet.")}</p>
                <div className="wk-card-a">
                  <button type="button" className="sm" disabled={pending} onClick={() => run(() => reserveTop(c.dealId, 30, week.start))}>{t("Reservar 30 min", "Reserve 30 min")}</button>
                  <button type="button" className="sm secondary" disabled={pending} onClick={() => run(() => reserveTop(c.dealId, 60, week.start))}>{t("Reservar 60 min", "Reserve 60 min")}</button>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      <section className="wk-series card" aria-labelledby="wk-ser-h">
        <div className="wk-sec-h"><h2 id="wk-ser-h">{t("Bloques que se repiten", "Blocks that repeat")}</h2><span className="grow" /><button type="button" className="sm secondary" onClick={() => openAdd(firstOpenDay, "08:00", "FUTURO", true)}>{t("+ Bloque que se repite", "+ Block that repeats")}</button></div>
        {week.series.length === 0 ? (
          <p className="small muted">{t("Aún no tienes bloques que se repitan. Sirven para proteger tiempo fijo cada semana: por ejemplo, lunes de 8:00 a 9:30 para activar clientes, o viernes de 2:00 a 3:00 para cartera.", "You have no repeating blocks yet. They protect fixed time every week: for example, Mondays 8:00 to 9:30 to activate customers, or Fridays 2:00 to 3:00 for collections.")}</p>
        ) : (
          <ul className="wk-ser-l">
            {week.series.map((s) => (
              <li key={s.id} data-paused={s.paused || undefined}>
                <span className="wk-ser-t"><i className="wk-dot" data-fam={s.family ?? "NONE"} /><b>{s.title}</b> <span className="src">{weekdaysText(s.weekdays, es)} · {clock(s.startMin)}–{clock(s.startMin + s.minutes)} · {fam(s.family)}{s.paused ? ` · ${t("en pausa", "paused")}` : ""}</span></span>
                <button type="button" className="sm secondary" onClick={() => setDlg({ mode: "series", s })}>{t("Cambiar todas", "Change all")}</button>
                {s.paused ? <button type="button" className="sm secondary" disabled={pending} onClick={() => run(() => setSeries(s.id, "resume"))}>{t("Reanudar", "Resume")}</button> : <button type="button" className="sm secondary" disabled={pending} onClick={() => run(() => setSeries(s.id, "pause"))}>{t("Pausar", "Pause")}</button>}
                <button type="button" className="sm secondary" disabled={pending} onClick={() => { if (window.confirm(t(`¿Terminar «${s.title}»? Deja de repetirse; lo que ya hiciste se conserva.`, `End "${s.title}"? It stops repeating; what you already did is kept.`))) run(() => setSeries(s.id, "end")); }}>{t("Terminar", "End")}</button>
              </li>
            ))}
          </ul>
        )}
        <p className="src">{t("Para cambiar un solo día, mueve o abre ese bloque en la semana: lo demás sigue igual.", "To change a single day, move or open that block in the week: the rest stays the same.")}</p>
      </section>
        </div>

        <aside className="wk-rail" aria-labelledby="wk-rail-h">
          <div className="wk-sec-h">
            <h2 id="wk-rail-h">{t("SOLU sugiere", "SOLU suggests")}</h2><span className="src">{week.suggestions.length}</span><span className="grow" />
          </div>
          <p className="src">{t("Cada línea sale de algo que SOLU ya tiene registrado. Tú decides qué entra en tu semana.", "Each line comes from something SOLU already has on record. You decide what goes into your week.")}</p>
          {dueCount > 0 && <button type="button" className="sm secondary wide" disabled={pending} onClick={() => run(() => scheduleDue(week.start))}>{t("Agendar lo que tiene fecha esta semana", "Schedule what is due this week")}</button>}
          {groups.map((g) => {
            const shown = more[g.key] ? g.items : g.items.slice(0, SUGGEST_FIRST);
            if (!g.f && !g.items.length) return null;
            return (
              <section key={g.key} className="wk-group" data-fam={g.key}>
                <h3><i className="wk-dot" data-fam={g.key} />{g.title}</h3>
                <div className="wk-group-s"><span className="src">{g.f ? fam(g.f) : ""}{g.items.length ? `${g.f ? " · " : ""}${g.items.length}` : ""}</span>{g.f && <button type="button" className="link small" onClick={() => openAdd(firstOpenDay, "", g.f)}>{t("+ Bloque", "+ Block")}</button>}</div>
                {g.items.length === 0 ? <p className="src">{t("Sin sugerencias aquí. Si quieres proteger tiempo para esto, crea un bloque.", "No suggestions here. If you want to protect time for this, create a block.")}</p> : (
                  <ul className="wk-sugs">{shown.map(sugCard)}</ul>
                )}
                {g.items.length > SUGGEST_FIRST && <button type="button" className="link small" onClick={() => setMore((m) => ({ ...m, [g.key]: !m[g.key] }))}>{more[g.key] ? t("Ver menos", "See fewer") : t(`Ver las ${g.items.length - SUGGEST_FIRST} más`, `See ${g.items.length - SUGGEST_FIRST} more`)}</button>}
              </section>
            );
          })}
          {week.kept.length > 0 && (
            <details className="wk-kept">
              <summary>{t(`Pospuestas, delegadas y sin acción (${week.kept.length})`, `Postponed, delegated and no action (${week.kept.length})`)}</summary>
              <ul>
                {week.kept.map((k) => (
                  <li key={k.key}>
                    <span><b>{k.title}</b> <span className="src">{k.state === "SNOOZED" ? t(`pospuesta hasta el ${k.until ? dayLong.format(asDate(k.until)) : ""}`, `postponed until ${k.until ? dayLong.format(asDate(k.until)) : ""}`) : k.state === "DELEGATED" ? t(`delegada a ${k.toName ?? ""}`, `delegated to ${k.toName ?? ""}`) : t("no requiere acción", "no action needed")}</span></span>
                    <button type="button" className="link small" disabled={pending} onClick={() => run(() => unmarkSuggestion(k.key))}>{t("Traer de vuelta", "Bring back")}</button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </aside>
      </div>


      <dialog ref={dref} className="wk-dlg" aria-labelledby="wk-dlg-h" onClose={() => setDlg(null)}>
        {dlg && <BlockDialog key={dlg.mode === "edit" ? dlg.block.id : dlg.mode === "series" ? dlg.s.id : `add-${dlg.day}-${dlg.time}-${dlg.family}-${dlg.repeat}`} dlg={dlg} week={week} es={es} links={links} pending={pending} close={() => setDlg(null)} run={(fn) => { setDlg(null); run(fn); }} />}
      </dialog>

      {ghost?.floating && <div className="wk-float" style={{ left: ghost.x + 12, top: ghost.y + 12 }} data-fam={ghost.fam ?? "NONE"}>{ghost.label}</div>}
      <div className="wk-toast" role="status" aria-live="polite" data-ok={msg ? (msg.ok ? "1" : "0") : undefined}>{msg?.text}</div>
    </div>
  );
}

function BlockDialog({ dlg, week, es, links, pending, close, run }: { dlg: Dlg; week: Week; es: boolean; links: string[]; pending: boolean; close: () => void; run: (fn: () => Promise<Done>) => void }) {
  const t = (a: string, b: string) => (es ? a : b);
  const b = dlg.mode === "edit" ? dlg.block : null;
  const s = dlg.mode === "series" ? dlg.s : null;
  const [title, setTitle] = useState(b?.title ?? s?.title ?? "");
  const [family, setFam] = useState<Family | "">(b?.family ?? s?.family ?? (dlg.mode === "add" ? dlg.family ?? "" : ""));
  const [activity, setActivity] = useState(b?.activity ?? s?.activity ?? "");
  const [day, setDay] = useState(b?.day ?? (dlg.mode === "add" ? dlg.day : week.start));
  const [time, setTime] = useState(b ? (b.start == null ? "" : clock(b.start)) : s ? clock(s.startMin) : dlg.mode === "add" ? dlg.time : "");
  const [minutes, setMinutes] = useState(b?.minutes ?? s?.minutes ?? 30);
  const [purpose, setPurpose] = useState(b?.purpose ?? "");
  const [link, setLink] = useState("");
  const [repeat, setRepeat] = useState(dlg.mode === "add" ? dlg.repeat : false);
  const wd0 = ((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
  const [weekdays, setWeekdays] = useState<number[]>(s?.weekdays ?? [wd0]);
  const [to, setTo] = useState("");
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
    <form onSubmit={submit} className="wk-form">
      <div className="wk-dlg-h"><h2 id="wk-dlg-h">{heading}</h2><button type="button" className="link" onClick={close} aria-label={t("Cerrar", "Close")}>×</button></div>
      {b?.done && <p className="note okn">{t("Este bloque está hecho.", "This block is done.")}</p>}
      {b?.from && <p className="src">{t(`Te lo pasó ${b.from}.`, `${b.from} handed it to you.`)}</p>}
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
      {b && (b.href || b.activity) && <p className="small">{b.activity ? <span className="muted">{activityLabel(b.activity, es)}{b.href ? " · " : ""}</span> : null}{b.href && <Link href={b.href}>{t("Abrir", "Open")} {b.dealCode ?? b.refLabel ?? b.account ?? t("lo relacionado", "what it is tied to")}</Link>}</p>}
      {b?.seriesId && <p className="src">{t("Este bloque se repite cada semana. Lo que cambies aquí vale solo para este día; para cambiarlos todos usa «Cambiar todas», abajo en la pantalla.", "This block repeats every week. What you change here applies to this day only; to change them all use \"Change all\", further down the screen.")}</p>}
      <div className="wk-dlg-a">
        <button type="submit" disabled={pending || ((isSeries || repeat) && weekdays.length === 0)}>{dlg.mode === "add" ? t("Agendar bloque", "Schedule block") : isSeries ? t("Guardar para todas", "Save for all") : t("Guardar", "Save")}</button>
        <button type="button" className="secondary" onClick={close}>{t("Cancelar", "Cancel")}</button>
      </div>
      {b && (
        <div className="wk-more">
          <div className="wk-more-a">
            <button type="button" className="sm secondary" disabled={pending} onClick={() => run(() => finishBlock(b.id, !b.done))}>{b.done ? t("Abrir de nuevo", "Open again") : t("Hecho", "Done")}</button>
            {!b.done && !b.seriesId && <button type="button" className="sm secondary" disabled={pending} onClick={() => run(() => toNextWeek(b.id))}>{t("Llevar a la próxima semana", "Move to next week")}</button>}
            {!b.done && <button type="button" className="sm secondary" disabled={pending} onClick={() => run(() => removeBlock(b.id, "unplan"))}>{t("Quitar de la semana", "Take out of the week")}</button>}
            {!b.seriesId && <button type="button" className="sm danger" disabled={pending} onClick={() => { if (window.confirm(t("¿Borrar este bloque? No queda en tus pendientes.", "Delete this block? It will not stay in your to-dos."))) run(() => removeBlock(b.id, "delete")); }}>{t("Borrar", "Delete")}</button>}
          </div>
          {!b.done && week.people.length > 0 && (
            <div className="wk-inline">
              <label>{t("Delegar a", "Delegate to")}<select value={to} onChange={(e) => setTo(e.target.value)}><option value="">{t("Elige una persona", "Choose a person")}</option>{week.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
              <button type="button" className="sm secondary" disabled={pending || !to} onClick={() => run(() => delegateBlock(b.id, to))}>{t("Pasar", "Hand over")}</button>
            </div>
          )}
          {!b.family && <p className="src">{t("Un clic en la familia y «Guardar» deja este bloque contado donde corresponde.", "One click on the family and \"Save\" counts this block where it belongs.")}</p>}
        </div>
      )}
    </form>
  );
}
