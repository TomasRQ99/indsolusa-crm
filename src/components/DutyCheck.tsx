"use client";

import { useEffect, useRef, useState } from "react";
import { countryName } from "@/lib/customer-fields";
import { DUTY_APPS, DUTY_DEFAULT_TO, appLabel, dutyConfidenceLabel, dutyConfidenceWhy, dutyFailText, optionAmounts, valuationText, type DutyApp } from "@/lib/duty";
import type { DutyDefaults, DutyValues, DutyView } from "@/lib/duty-check";
import { chooseDuty, dutyCheckState, startDutyCheck } from "@/app/(app)/deals/duty-actions";
import { CountryPicker } from "./CountryPicker";
import type { ToolStatus } from "@/lib/sheet-tools";

// "Calcular con IA" under Impuestos on the cost sheet (owner, 2026-11-30). It lives INSIDE the sheet's form, so
// nothing here has a `name` (it is not part of what the sheet saves) and every button is type="button". Picking an
// option writes its amount in the sheet's "Impuestos" box; the person then saves the sheet as always.

export function DutyCheck({ lang, dealId, quoteId, values, last, defaults, saveLabel, editable = true, embedded, onStatus }: {
  /** Inside the sheet's «Herramientas» panel: the panel already has the title. */
  embedded?: boolean; onStatus?: (s: ToolStatus) => void;
  lang: "ES" | "EN"; dealId: string; quoteId?: string | null;
  /** The SAVED values of the sheet: what the amounts are worked out from. */
  values: DutyValues; last: DutyView | null; defaults: DutyDefaults;
  /** The name of the sheet's save button, to say what is left to do after picking. */
  saveLabel: string; editable?: boolean;
}) {
  const en = lang === "EN";
  const t = (es: string, e: string) => (en ? e : es);
  const box = useRef<HTMLDivElement>(null);
  const [from, setFrom] = useState(defaults.from);
  const [madeIn, setMadeIn] = useState(defaults.madeIn);
  const [to, setTo] = useState(defaults.to);
  const [place, setPlace] = useState(defaults.toPlace);
  /** A country typed that is not on the list, by box: nothing is asked to the AI until it is chosen or added. */
  const [odd, setOdd] = useState<Record<string, string>>({});
  const [apps, setApps] = useState<DutyApp[]>(defaults.apps);
  const [check, setCheck] = useState<DutyView | null>(last);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ good: boolean; text: string } | null>(null);
  const [sec, setSec] = useState(0);
  const nf = (n: number) => new Intl.NumberFormat(en ? "en-US" : "es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
  const pc = (n: number) => new Intl.NumberFormat(en ? "en-US" : "es-CO", { maximumFractionDigits: 4 }).format(n);
  const cn = (c: string | null | undefined) => (c ? countryName(c, !en) || c : "");
  const day = (iso: string | null) => (iso ? new Intl.DateTimeFormat(en ? "en-US" : "es-CO", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)) : "");
  const running = check?.status === "RUNNING";

  // While a check runs: the clock, and a question to the server every few seconds.
  useEffect(() => {
    if (!running || !check) return;
    const started = new Date(check.startedAt).getTime();
    const clock = () => setSec(Math.max(0, Math.round((Date.now() - started) / 1000)));
    clock();
    const tick = window.setInterval(clock, 1000);
    let alive = true;
    const poll = window.setInterval(async () => {
      const v = await dutyCheckState(check.id).catch(() => null);
      if (alive && v && v.status !== "RUNNING") setCheck(v);
    }, 4000);
    return () => { alive = false; window.clearInterval(tick); window.clearInterval(poll); };
  }, [running, check]);

  const toggle = (k: DutyApp) => setApps((a) => (a.includes(k) ? a.filter((x) => x !== k) : [...a, k]));

  async function start() {
    setMsg(null);
    const lost = [odd.from, odd.madeIn, odd.to].find(Boolean);
    if (lost) { setMsg({ good: false, text: t(`«${lost}» no está en la lista de países: elige uno o agrégalo a la lista.`, `“${lost}” is not on the country list: choose one or add it to the list.`) }); return; }
    if (!from) { setMsg({ good: false, text: t("Elige de qué país sale la mercancía.", "Choose the country the goods leave from.") }); return; }
    if (!values.pieces.length) { setMsg({ good: false, text: dutyFailText("PIECES", t) }); return; }
    setBusy(true);
    const r = await startDutyCheck(dealId, quoteId ?? null, { from, madeIn, to, toPlace: place, apps }).catch(() => null);
    setBusy(false);
    if (!r) { setMsg({ good: false, text: t("No se pudo iniciar la consulta. Intenta otra vez.", "The check could not be started. Try again.") }); return; }
    if (!r.ok) {
      setMsg({ good: false, text: r.reason === "OFF"
        ? t("La inteligencia artificial todavía no está conectada: pídele a Gerencia que la active en ADMINISTRACIÓN → Inteligencia artificial. Mientras tanto escribe el valor a mano.", "The AI is not connected yet: ask Management to turn it on under ADMINISTRATION → Artificial intelligence. Meanwhile type the amount by hand.")
        : dutyFailText(r.reason, t) });
      return;
    }
    setCheck(r.check);
  }

  async function pick(n: number) {
    if (!check) return;
    setMsg(null); setBusy(true);
    const r = await chooseDuty(check.id, n).catch(() => null);
    setBusy(false);
    if (!r || !r.ok) { setMsg({ good: false, text: t("No se pudo usar esa opción. Intenta otra vez.", "That option could not be used. Try again.") }); return; }
    setCheck(r.check);
    const form = box.current?.closest("form");
    const tax = form?.elements.namedItem("taxCost") as HTMLInputElement | null;
    if (tax) {
      tax.value = r.amount.toFixed(2);
      tax.dispatchEvent(new Event("input", { bubbles: true }));
      tax.classList.add("duty-set");
    }
    // On the quote the sheet asks where each amount comes from: answered with the option, when the box is empty.
    const src = form?.elements.namedItem("otherSrc") as HTMLInputElement | null;
    const opt = r.check.result?.options[n];
    if (src && !src.value.trim() && opt) {
      const host = (() => { try { return new URL(opt.sources[0]?.url ?? "").hostname.replace(/^www\./, ""); } catch { return ""; } })();
      src.value = `${t("Impuestos: consulta con IA", "Taxes: AI check")} · ${opt.title}${host ? ` · ${host}` : ""}`.slice(0, 200);
      src.dispatchEvent(new Event("input", { bubbles: true }));
    }
    setMsg({ good: true, text: t(`Listo: se escribió USD ${nf(r.amount)} en «Impuestos» y el total de abajo ya lo cuenta. Para dejarlo guardado, oprime «${saveLabel}».`, `Done: USD ${nf(r.amount)} was written in “Taxes” and the total below already counts it. To keep it, press “${saveLabel}”.`) });
  }

  const res = check?.status === "DONE" ? check.result : null;
  const noValue = !(values.productUsd > 0);
  // What the panel shows on this tool's closed row.
  const statusText = running ? t("Consultando el arancel…", "Looking up the duty…")
    : check?.status === "FAILED" ? t("La última consulta no se completó", "The last check did not finish")
    : res && check ? (check.chosen != null && check.chosenAmount != null ? t(`Tasa elegida: USD ${nf(check.chosenAmount)}`, `Rate chosen: USD ${nf(check.chosenAmount)}`) : t(`Resultado listo: ${res.options.length} ${res.options.length === 1 ? "opción" : "opciones"}, falta elegir`, `Result ready: ${res.options.length} ${res.options.length === 1 ? "option" : "options"}, none chosen yet`))
    : null;
  const statusTone = running ? "run" : check?.status === "FAILED" ? "fail" : "done";
  useEffect(() => { onStatus?.(statusText ? { tone: statusTone, text: statusText } : null); }, [statusText, statusTone]); // eslint-disable-line react-hooks/exhaustive-deps
  const mm = Math.floor(sec / 60), ss = String(sec % 60).padStart(2, "0");

  return (
    <div ref={box} className="duty" id="impuestos-ia">
      <div className="duty-h">
        {!embedded && <b>{t("Calcular impuestos con IA", "Calculate taxes with AI")}</b>}
        <span className="src">{t("La IA busca en internet el arancel de estas piezas entre los dos países y te da opciones, cada una con su tasa, en qué se basa y sus excepciones. Eliges una y su valor pasa a «Impuestos». Es un estimado: la aduana tiene la última palabra.", "The AI searches the internet for the duty on these pieces between the two countries and gives you options, each with its rate, what it is based on and its exceptions. You pick one and its amount goes into “Taxes”. It is an estimate: customs has the last word.")}</span>
      </div>

      {editable && (
        <>
          <div className="duty-q">
            <label>{t("Sale de (país del proveedor)", "Ships from (supplier's country)")}
              <CountryPicker lang={lang} value={from} onChange={(c, typed) => { setFrom(c); setOdd((o) => ({ ...o, from: typed })); }} label={t("País de donde sale la mercancía", "Country the goods leave from")} />
            </label>
            <label>{t("Fabricado en", "Made in")}
              <CountryPicker lang={lang} value={madeIn} onChange={(c, typed) => { setMadeIn(c); setOdd((o) => ({ ...o, madeIn: typed })); }} emptyLabel={t("No sé: que la IA lo busque", "I don't know: let the AI look")} label={t("País donde se fabricó", "Country of manufacture")} />
            </label>
            <label>{t("Se entrega en (país)", "Delivered to (country)")}
              <CountryPicker lang={lang} value={to} onChange={(c, typed) => { setTo(c); setOdd((o) => ({ ...o, to: typed })); if (c && c !== to) setPlace(c === DUTY_DEFAULT_TO.country ? DUTY_DEFAULT_TO.place : ""); }} label={t("País donde se entrega", "Country of delivery")} />
            </label>
            <label>{t("Ciudad o estado de entrega", "City or state of delivery")}
              <input value={place} maxLength={80} onChange={(e) => setPlace(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} placeholder={to === DUTY_DEFAULT_TO.country ? DUTY_DEFAULT_TO.place : t("Opcional", "Optional")} />
            </label>
          </div>
          <fieldset className="duty-apps">
            <legend>{t("Qué considerar (marca todo lo que aplique)", "What to consider (tick all that apply)")}</legend>
            {DUTY_APPS.map((a) => (
              <label key={a.k} className={a.fixed ? "fixed" : undefined}>
                <input type="checkbox" checked={a.fixed || apps.includes(a.k)} disabled={a.fixed} onChange={() => toggle(a.k)} />
                <span>{t(a.es, a.en)}<small>{t(a.hintEs, a.hintEn)}</small></span>
              </label>
            ))}
          </fieldset>
          <div className="duty-go">
            <button type="button" className="btn" onClick={start} disabled={busy || running}>{check ? t("Calcular otra vez con IA", "Calculate again with AI") : t("Calcular con IA", "Calculate with AI")}</button>
            <span className="src">
              {values.pieces.length
                ? t(`Se calcula con lo guardado en esta hoja: ${values.pieces.length} pieza(s) · productos USD ${nf(values.productUsd)} · envío USD ${nf(values.freightUsd)}. Si cambiaste algo arriba, guarda primero.`, `It is calculated from what is saved on this sheet: ${values.pieces.length} piece(s) · products USD ${nf(values.productUsd)} · shipping USD ${nf(values.freightUsd)}. If you changed something above, save first.`)
                : dutyFailText("PIECES", t)}
            </span>
          </div>
        </>
      )}

      {msg && <p className={`note ${msg.good ? "okn" : "risk"}`} role="status" style={{ margin: 0 }}>{msg.text}</p>}

      {running && (
        <div className="wl-wait" role="status" aria-live="polite">
          <span className="wl-spin" aria-hidden />
          <div>
            <b>{sec < 25 ? t("Clasificando las piezas…", "Classifying the pieces…") : sec < 90 ? t("Buscando el arancel del país de destino…", "Looking up the destination country's tariff…") : t("Revisando acuerdos y excepciones…", "Checking agreements and exceptions…")}</b>
            <div className="src">{t(`Tiempo: ${mm}:${ss}. Suele tardar de 1 a 3 minutos. Puedes seguir llenando la hoja.`, `Time: ${mm}:${ss}. It usually takes 1 to 3 minutes. You can keep filling the sheet.`)}</div>
          </div>
        </div>
      )}

      {check?.status === "FAILED" && (
        <p className="note risk" role="status" style={{ margin: 0 }}>
          <b>{dutyFailText(check.failCode, t)}</b>{check.failNote ? ` ${check.failNote}` : ""} {t("No se cambió nada en la hoja. Puedes calcular otra vez o escribir el valor a mano.", "Nothing changed on the sheet. You can calculate again or type the amount by hand.")}
        </p>
      )}

      {res && check && (
        <div className="duty-res">
          <div className="duty-meta">
            <b>{t("Resultado", "Result")}: {cn(check.input.from)} → {[check.input.toPlace, cn(check.input.to)].filter(Boolean).join(", ")}</b>
            <span className="src">{t(`Consulta de ${check.userName} · ${day(check.startedAt)} · Se consideró: ${check.input.apps.map((a) => appLabel(a, t)).join(", ")}`, `Check by ${check.userName} · ${day(check.startedAt)} · Considered: ${check.input.apps.map((a) => appLabel(a, t)).join(", ")}`)}</span>
          </div>
          {res.summary && <p className="duty-sum">{res.summary}</p>}
          <p className="src" style={{ margin: 0 }}>
            <b>{t(`Base que usa ${cn(check.input.to)}`, `Base ${cn(check.input.to)} uses`)}:</b> {valuationText(res.valuation, t)}{res.valuationNote ? `. ${res.valuationNote}` : ""}
          </p>
          {res.pieces.length > 0 && (
            <ul className="duty-pieces">
              {res.pieces.map((p) => {
                const mine = check.input.pieces.find((x) => x.n === p.n);
                return (
                  <li key={p.n}>
                    <b>{p.n}. {mine?.code || mine?.description?.slice(0, 60) || t("Pieza", "Piece")}</b>
                    {" · "}{t("posición arancelaria", "tariff heading")} <span className="mono">{p.hsCode ?? t("sin determinar", "not determined")}</span>{p.hsNote ? ` (${p.hsNote})` : ""}
                    {" · "}{p.madeIn ? `${t("fabricado en", "made in")} ${cn(p.madeIn)}${p.madeInBasis === "ASSUMED" ? t(" (supuesto de la IA: confírmalo)", " (assumed by the AI: confirm it)") : ""}` : t("país de fabricación sin determinar", "country of manufacture not determined")}
                  </li>
                );
              })}
            </ul>
          )}
          {noValue && <p className="note attn" style={{ margin: 0 }}>{t("Todavía no hay un costo de productos guardado: las opciones muestran la tasa, y el valor en dinero saldrá cuando guardes el precio del proveedor.", "There is no saved product cost yet: the options show the rate, and the amount in money will appear once you save the supplier's price.")}</p>}
          <div className="duty-opts">
            {res.options.map((o, n) => {
              const a = optionAmounts(o, res.valuation, values);
              const on = check.chosen === n;
              return (
                <div key={n} className={`duty-opt${on ? " on" : ""}`}>
                  <div className="duty-opt-h">
                    <b>{o.title}</b>
                    <span className={`duty-conf ${o.confidence.toLowerCase()}`} title={dutyConfidenceWhy(o.confidence, t)}>{dutyConfidenceLabel(o.confidence, t)}</span>
                    <span className="grow" />
                    <span className="duty-total">USD {nf(a.total)}</span>
                  </div>
                  <table className="duty-lines">
                    <tbody>
                      {a.lines.map((l, i) => (
                        <tr key={i}>
                          <td>{l.charge.name}<small>{appLabel(l.charge.app, t)}{l.charge.piece > 0 ? ` · ${t("pieza", "piece")} ${l.charge.piece}` : ""}{l.charge.note ? ` · ${l.charge.note}` : ""}</small></td>
                          <td className="r">{l.charge.base === "FIXED" ? t("valor fijo", "flat amount") : `${pc(l.charge.ratePct)} % ${t("sobre", "on")} USD ${nf(l.base)}`}{l.charge.base === "VALUE_PLUS_DUTIES" && <small>{t("valor + aranceles", "value + duties")}</small>}{l.capped && <small>{l.capped === "MIN" ? t("se cobra el mínimo", "the minimum is charged") : t("se cobra el máximo", "the maximum is charged")}</small>}</td>
                          <td className="r mono">{nf(l.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <dl className="duty-why">
                    {o.basedOn && <><dt>{t("En qué se basa", "Based on")}</dt><dd>{o.basedOn}</dd></>}
                    {o.conditions && <><dt>{t("Para que aplique", "For it to apply")}</dt><dd>{o.conditions}</dd></>}
                    {o.exceptions && <><dt>{t("Excepciones", "Exceptions")}</dt><dd>{o.exceptions}</dd></>}
                    <dt>{t("Fuente", "Source")}</dt>
                    <dd>
                      {o.sources.length ? o.sources.map((s, i) => {
                        const host = (() => { try { return new URL(s.url).hostname.replace(/^www\./, ""); } catch { return s.url; } })();
                        return <span key={i} className="duty-src"><a href={s.url} target="_blank" rel="noopener noreferrer">{host}</a>{s.official ? ` (${t("oficial", "official")})` : ""}{!s.seen ? ` (${t("enlace sin comprobar", "link not verified")})` : ""}</span>;
                      }) : t("La IA no entregó una página para esta tasa.", "The AI gave no page for this rate.")}
                      <small>{dutyConfidenceWhy(o.confidence, t)}</small>
                    </dd>
                  </dl>
                  <div className="duty-opt-f">
                    {editable && <button type="button" className={on ? "btn secondary sm" : "btn sm"} onClick={() => pick(n)} disabled={busy || noValue}>{on ? t("Usar esta tasa otra vez", "Use this rate again") : t("Usar esta tasa", "Use this rate")}</button>}
                    {on && <span className="src">{t(`Elegida por ${check.chosenBy ?? ""} · ${day(check.chosenAt)} · dio USD ${nf(check.chosenAmount ?? 0)}`, `Chosen by ${check.chosenBy ?? ""} · ${day(check.chosenAt)} · it gave USD ${nf(check.chosenAmount ?? 0)}`)}{check.chosenAmount != null && Math.abs(check.chosenAmount - a.total) > 0.005 ? t(` · con los valores de hoy da USD ${nf(a.total)}`, ` · with today's values it gives USD ${nf(a.total)}`) : ""}</span>}
                  </div>
                </div>
              );
            })}
          </div>
          {res.warnings.length > 0 && (
            <div className="note attn" style={{ margin: 0 }}>
              <b>{t("Lo que puede cambiar el resultado", "What could change the result")}</b>
              <ul>{res.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
            </div>
          )}
          {res.questions.length > 0 && (
            <div className="src">
              <b>{t("Preguntas que afinarían el cálculo", "Questions that would sharpen the calculation")}:</b>
              <ul>{res.questions.map((w, i) => <li key={i}>{w}</li>)}</ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
