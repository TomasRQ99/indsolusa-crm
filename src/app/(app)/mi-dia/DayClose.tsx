"use client";

import Link from "next/link";
import { useState, useSyncExternalStore, useTransition } from "react";
import type { DayClose as Close } from "@/lib/my-close";
import { CLOSE_AREAS } from "@/lib/close-rules";
import { clock, FAMILY, hm, type Family } from "@/lib/week-rules";
import { closeDay, placeBlock, reopenDay, scheduleSuggestion, type Done } from "../mi-plan/actions";
import { CloseAsk, type AskSave } from "./CloseAsk";
import { FamIcon } from "../mi-plan/BlockDialog";

// MI DÍA, «Mi cierre de hoy» (owner's document §23–§24). At the closing hour SOLU puts the day together by itself:
// what was planned and done, the time used, what moved in each family, what is still pending and 3 to 5 moves for
// tomorrow. It ends with one optional question; «No, cerrar día» closes it as it is. Nothing here is a control:
// the figures are the person's own, told in the same neutral ink, and nothing that went over is painted red.

// The card changes place when the day is closed or opened again (on top while it waits, under «Tu día» once closed),
// so React builds it anew there. Its message lives outside the card, and the card in its new place still shows it.
type Msg = { text: string; ok: boolean } | null;
let flash: Msg = null;
let flashTimer: ReturnType<typeof setTimeout> | undefined;
const flashSubs = new Set<() => void>();
const setFlash = (m: Msg) => {
  flash = m;
  clearTimeout(flashTimer);
  if (m) flashTimer = setTimeout(() => setFlash(null), 9000);
  flashSubs.forEach((f) => f());
};
const onFlash = (f: () => void) => { flashSubs.add(f); return () => { flashSubs.delete(f); }; };

export function DayClose({ c, lang, open }: { c: Close; lang: "ES" | "EN"; open: boolean }) {
  const es = lang === "ES";
  const t = (a: string, b: string) => (es ? a : b);
  const dayFmt = new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });
  const asDate = (s: string) => new Date(`${s}T00:00:00Z`);
  const hourOf = (iso: string) => new Intl.DateTimeFormat(es ? "es-CO" : "en-US", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Bogota" }).format(new Date(iso));
  const famShort = (f: Family | null) => (f ? (es ? FAMILY[f].short.es : FAMILY[f].short.en) : t("Sin familia", "No family"));

  const [pending, start] = useTransition();
  const msg = useSyncExternalStore(onFlash, () => flash, () => null);
  const setMsg = setFlash;
  const [done, setDone] = useState<Set<string>>(new Set());

  const run = (fn: () => Promise<Done>, after?: () => void) => {
    start(async () => {
      try {
        const r = await fn();
        if (r.msg) setMsg({ text: r.msg + (r.cal ? t(" Tu Outlook no se pudo actualizar; quedó guardado en SOLU.", " Your Outlook could not be updated; it is saved in SOLU.") : ""), ok: r.ok });
        if (r.ok) after?.();
      } catch {
        setMsg({ text: t("No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.", "It could not be saved. Check your connection and try again."), ok: false });
      }
    });
  };
  const figures = { planned: c.tally.planned, executed: c.tally.executed, moved: c.tally.moved, open: c.tally.open, unplanned: c.tally.unplanned, real: c.tally.real, plannedMin: c.tally.plannedMin };
  const save = (v: AskSave) => new Promise<boolean>((resolve) => {
    start(async () => {
      try {
        const r = await closeDay({ ...v, figures });
        if (r.msg) setMsg({ text: r.msg, ok: r.ok });
        resolve(r.ok);
      } catch {
        setMsg({ text: t("No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.", "It could not be saved. Check your connection and try again."), ok: false });
        resolve(false);
      }
    });
  });
  const markDone = (key: string) => setDone((s) => new Set(s).add(key));
  // «Finalizar» opens the same window «Tu día» uses, on that block.
  const finishBlock = (id: string) => window.dispatchEvent(new CustomEvent("solu:finish", { detail: id }));

  const tomorrowName = dayFmt.format(asDate(c.tomorrow.date));
  const T = c.tally;

  return (
    <section className="mblock cz" data-zone="close" aria-labelledby="h-cierre" id="cierre" data-busy={pending || undefined}>
      <details className="cz-d" open={open}>
        <summary>
          <b id="h-cierre">{t("MI CIERRE DE HOY", "MY CLOSING TODAY")}</b>
          <span>
            {c.closed
              ? t(`Día cerrado a las ${hourOf(c.closed.at)}`, `Day closed at ${hourOf(c.closed.at)}`)
              : c.ready
                ? t("Listo: SOLU armó tu día", "Ready: SOLU put your day together")
                : t(`Se arma a las ${c.closeTime} · puedes verlo ahora`, `It comes together at ${c.closeTime} · you can see it now`)}
          </span>
          <span className="cz-sum">{t(`${T.executed} de ${T.planned} bloques · ${hm(T.real)}`, `${T.executed} of ${T.planned} blocks · ${hm(T.real)}`)}</span>
        </summary>

        <div className="cz-body">
          <dl className="cz-stats" aria-label={t("Tu día en cifras", "Your day in figures")}>
            <div><dt>{t("Planeado", "Planned")}</dt><dd>{T.planned} <small>{T.planned === 1 ? t("bloque", "block") : t("bloques", "blocks")}</small></dd></div>
            <div><dt>{t("Ejecutado", "Done")}</dt><dd>{T.executed}{T.unneeded > 0 && <small>{t(` · ${T.unneeded} no fue necesario`, ` · ${T.unneeded} not needed`)}</small>}</dd></div>
            <div><dt>{t("Reprogramado", "Rescheduled")}</dt><dd>{T.moved}</dd></div>
            <div><dt>{t("Tiempo utilizado", "Time used")}</dt><dd>{hm(T.real)} <small>{t(`de ${hm(T.plannedMin)} planeadas`, `of ${hm(T.plannedMin)} planned`)}</small></dd></div>
          </dl>
          {T.unplanned > 0 && <p className="src">{t(`Además hiciste ${T.unplanned} ${T.unplanned === 1 ? "trabajo no planeado" : "trabajos no planeados"}: también cuentan en el tiempo utilizado.`, `You also did ${T.unplanned} ${T.unplanned === 1 ? "piece" : "pieces"} of work that was not planned: they count in the time used too.`)}</p>}

          <div className="cz-areas">
            {CLOSE_AREAS.map((a) => {
              const x = c.areas.find((y) => y.key === a.key)!;
              return (
                <div key={a.key} className="cz-area" data-fam={a.key}>
                  <b><FamIcon f={a.key} /> {es ? a.name.es : a.name.en}</b>
                  <small>{x.blocks || x.minutes ? t(`${x.blocks} ${x.blocks === 1 ? "bloque cerrado" : "bloques cerrados"} · ${hm(x.minutes)}`, `${x.blocks} ${x.blocks === 1 ? "block closed" : "blocks closed"} · ${hm(x.minutes)}`) : t("Sin bloques hoy", "No blocks today")}</small>
                  {x.facts.length ? (
                    <ul>{x.facts.map((f, k) => <li key={k}>{f.href ? <Link href={f.href}>{f.text}</Link> : f.text}</li>)}</ul>
                  ) : (
                    <p className="quiet-p">{t("Nada registrado hoy.", "Nothing on record today.")}</p>
                  )}
                </div>
              );
            })}
          </div>
          {(c.other.blocks > 0 || c.other.minutes > 0) && <p className="src">{t(`Recursos y otros: ${c.other.blocks} ${c.other.blocks === 1 ? "bloque cerrado" : "bloques cerrados"} · ${hm(c.other.minutes)}.`, `Resources and other: ${c.other.blocks} ${c.other.blocks === 1 ? "block closed" : "blocks closed"} · ${hm(c.other.minutes)}.`)}</p>}

          <div className="cz-part">
            <b>{t("Pendientes importantes", "Important pending items")}</b>
            {c.pending.length + c.risks.length === 0 ? (
              <p className="quiet-p">{t("No quedó nada abierto de hoy.", "Nothing from today is left open.")}</p>
            ) : (
              <ul className="cz-list">
                {c.pending.map((p) => (
                  <li key={p.id} data-fam={p.family ?? "NONE"} data-done={done.has(p.id) || undefined}>
                    <span className="cz-when">{p.start != null ? clock(p.start) : <small>{t("sin hora", "no hour")}</small>}</span>
                    <span className="cz-t"><b><FamIcon f={p.family} /> {p.title}</b><small>{[famShort(p.family), p.code].filter(Boolean).join(" · ")}</small></span>
                    <span className="dy-btns">
                      {done.has(p.id) ? <small>{t("Pasó a mañana", "Moved to tomorrow")}</small> : (
                        <>
                          <button type="button" className="sm secondary" disabled={pending} onClick={() => run(() => placeBlock(p.id, c.tomorrow.date, null, p.minutes), () => markDone(p.id))}>{t("Pasar a mañana", "Move to tomorrow")}</button>
                          <button type="button" className="sm secondary" onClick={() => finishBlock(p.id)}>{t("Finalizar", "Finish")}</button>
                        </>
                      )}
                    </span>
                  </li>
                ))}
                {c.risks.map((r) => (
                  <li key={r.key} data-fam="NONE" className="cz-risk">
                    <span className="cz-when"><span className="pill risk">{t("Riesgo", "Risk")}</span></span>
                    <span className="cz-t"><b>{r.title}</b><small>{r.detail}</small></span>
                    <span className="dy-btns">{r.href && <Link className="btn sm secondary" href={r.href}>{t("Abrir", "Open")}</Link>}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="cz-part">
            <b>{t(`Mañana · ${tomorrowName}`, `Tomorrow · ${tomorrowName}`)}</b>
            <span className="src">{t("Los movimientos que SOLU sugiere para empezar bien el día.", "The moves SOLU suggests to start the day well.")}</span>
            {c.tomorrow.moves.length === 0 ? (
              <p className="quiet-p">{t("Nada urgente para mañana. Buen momento para planear con calma en Mi semana.", "Nothing urgent for tomorrow. A good moment to plan calmly in My week.")}</p>
            ) : (
              <ol className="cz-list">
                {c.tomorrow.moves.map((m) => (
                  <li key={m.key} data-fam={m.family ?? "NONE"} data-done={done.has(m.key) || undefined}>
                    <span className="cz-when">{m.kind === "block" ? (m.start != null ? clock(m.start) : <small>{t("sin hora", "no hour")}</small>) : m.tone === "risk" ? <span className="pill risk">{t("Riesgo", "Risk")}</span> : m.tone === "attn" ? <span className="pill attn">{t("Atención", "Attention")}</span> : <small>{famShort(m.family)}</small>}</span>
                    <span className="cz-t"><b><FamIcon f={m.family} /> {m.title}</b>{m.detail && <small>{m.detail}</small>}</span>
                    <span className="dy-btns">
                      {m.kind === "block"
                        ? <small>{t("Ya está en tu agenda", "Already in your plan")}</small>
                        : done.has(m.key)
                          ? <small>{t("Agendado", "Scheduled")}</small>
                          : <button type="button" className="sm" disabled={pending} onClick={() => run(() => scheduleSuggestion(m.key, c.tomorrow.weekStart, undefined, c.tomorrow.date), () => markDone(m.key))}>{t("Agendar mañana", "Schedule tomorrow")}</button>}
                      {m.href && <Link className="btn sm secondary" href={m.href}>{t("Abrir", "Open")}</Link>}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <CloseAsk es={es} kind="day" closed={c.closed} pending={pending} save={save} reopen={() => run(() => reopenDay())} />

          {c.weekEnds && (
            <p className="cz-week"><Link href={`/mi-plan/cierre?w=${c.date}`}>{t("Hoy termina tu semana de trabajo: ver el cierre de la semana", "Your working week ends today: see the closing of the week")} ›</Link></p>
          )}
        </div>
      </details>
      <div className="wk-toast" role="status" aria-live="polite" data-ok={msg ? (msg.ok ? "1" : "0") : undefined}>{msg?.text}</div>
    </section>
  );
}
