"use client";

import { useEffect, useState } from "react";
import { COUNTRIES, countryName } from "@/lib/customer-fields";
import { dutyConfidenceLabel, dutyConfidenceWhy } from "@/lib/duty";
import { byArea, levelLabel, levelTone, tariffFailText, worstLevel, type TariffPiece } from "@/lib/tariff";
import type { TariffDefaults, TariffView } from "@/lib/tariff-check";
import { confirmTariff, startTariffCheck, tariffCheckState } from "@/app/(app)/deals/tariff-actions";

// «POSICIÓN ARANCELARIA Y RESTRICCIONES» on the Need's Localizar tab (owner, 2026-12-07): the AI classifies the
// pieces and looks up what restricts moving them to the destination country; a person confirms it afterwards.

export function TariffCheck({ lang, dealId, pieces, last, defaults, editable }: {
  lang: "ES" | "EN"; dealId: string; pieces: TariffPiece[]; last: TariffView | null; defaults: TariffDefaults; editable: boolean;
}) {
  const en = lang === "EN";
  const t = (es: string, e: string) => (en ? e : es);
  const [from, setFrom] = useState(defaults.from);
  const [madeIn, setMadeIn] = useState(defaults.madeIn);
  const [to, setTo] = useState(defaults.to);
  const [check, setCheck] = useState<TariffView | null>(last);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ good: boolean; text: string } | null>(null);
  const [sec, setSec] = useState(0);
  const [note, setNote] = useState("");
  const cn = (c: string | null | undefined) => (c ? countryName(c, !en) || c : "");
  const day = (iso: string | null) => (iso ? new Intl.DateTimeFormat(en ? "en-US" : "es-CO", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)) : "");
  const countries = [...COUNTRIES.slice(0, 2), ...[...COUNTRIES.slice(2)].sort((a, b) => (en ? a.en.localeCompare(b.en) : a.es.localeCompare(b.es)))];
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
      const v = await tariffCheckState(check.id).catch(() => null);
      if (alive && v && v.status !== "RUNNING") setCheck(v);
    }, 4000);
    return () => { alive = false; window.clearInterval(tick); window.clearInterval(poll); };
  }, [running, check]);

  async function start() {
    setMsg(null);
    if (!pieces.length) { setMsg({ good: false, text: tariffFailText("PIECES", t) }); return; }
    setBusy(true);
    const r = await startTariffCheck(dealId, { from, madeIn, to }).catch(() => null);
    setBusy(false);
    if (!r) { setMsg({ good: false, text: t("No se pudo iniciar la revisión. Intenta otra vez.", "The check could not be started. Try again.") }); return; }
    if (!r.ok) { setMsg({ good: false, text: tariffFailText(r.reason, t) }); return; }
    setCheck(r.check);
  }

  async function confirm(undo: boolean) {
    if (!check) return;
    setMsg(null); setBusy(true);
    const v = await confirmTariff(check.id, note, undo).catch(() => null);
    setBusy(false);
    if (!v) { setMsg({ good: false, text: t("No se pudo guardar. Intenta otra vez.", "It could not be saved. Try again.") }); return; }
    setCheck(v); setNote("");
    setMsg({ good: true, text: undo ? t("Se quitó la marca de «revisada».", "The “reviewed” mark was removed.") : t("Listo: quedó marcada como revisada, con tu nombre y la fecha.", "Done: it is marked as reviewed, with your name and the date.") });
  }

  const res = check?.status === "DONE" ? check.result : null;
  const worst = res ? worstLevel(res.findings) : null;
  const mm = Math.floor(sec / 60), ss = String(sec % 60).padStart(2, "0");

  return (
    <section className="jblock" id="arancel">
      <div className="jbh">
        <b>{t("POSICIÓN ARANCELARIA Y RESTRICCIONES", "TARIFF HEADING & RESTRICTIONS")}</b><span className="grow" />
        {res && worst ? <span className={`sig ${levelTone(worst)}`}>{worst === "NONE" ? t("Sin restricciones encontradas", "No restrictions found") : levelLabel(worst, t)}</span> : <span className="sig wait">{t("Sin revisar", "Not checked")}</span>}
        {check?.confirmedAt && <span className="sig ok" style={{ marginLeft: 6 }}>{t("Revisada", "Reviewed")}</span>}
      </div>
      <p className="src">{t("Antes de elegir proveedor: bajo qué posición arancelaria entra la pieza al país de destino, y si algo restringe su transporte, su entrada al país o su salida del país de origen. La IA lo busca en internet y SOLU marca qué tan firme es cada dato. Es una indicación para confirmar con la agencia de aduana y el transportador, no un concepto oficial.", "Before choosing a supplier: under which tariff heading the piece enters the destination country, and whether anything restricts its transport, its entry into the country or its leaving the country of origin. The AI searches the internet and SOLU marks how firm each fact is. It is an indication to confirm with the customs broker and the carrier, not an official ruling.")}</p>

      {editable && (
        <div className="duty" style={{ marginTop: 10 }}>
          <div className="duty-q">
            <label>{t("País de destino", "Destination country")}
              <select value={to} onChange={(e) => setTo(e.currentTarget.value)} aria-label={t("País de destino", "Destination country")}>
                {countries.map((c) => <option key={c.code} value={c.code}>{en ? c.en : c.es}</option>)}
              </select>
            </label>
            <label>{t("Sale de (país del proveedor)", "Ships from (supplier's country)")}
              <select value={from} onChange={(e) => setFrom(e.currentTarget.value)} aria-label={t("País de donde sale la mercancía", "Country the goods leave from")}>
                <option value="">{t("Todavía no sé", "I don't know yet")}</option>
                {countries.map((c) => <option key={c.code} value={c.code}>{en ? c.en : c.es}</option>)}
              </select>
            </label>
            <label>{t("Fabricado en", "Made in")}
              <select value={madeIn} onChange={(e) => setMadeIn(e.currentTarget.value)} aria-label={t("País donde se fabricó", "Country of manufacture")}>
                <option value="">{t("No sé: que la IA lo busque", "I don't know: let the AI look")}</option>
                {countries.map((c) => <option key={c.code} value={c.code}>{en ? c.en : c.es}</option>)}
              </select>
            </label>
          </div>
          <div className="duty-go">
            <button type="button" className="btn" onClick={start} disabled={busy || running}>{check ? t("Revisar otra vez con IA", "Check again with AI") : t("Revisar con IA", "Check with AI")}</button>
            <span className="src">{pieces.length ? t(`Se revisa con lo guardado en «1 · LA PIEZA»: ${pieces.length} pieza(s). Solo el país de destino es obligatorio.`, `It is checked with what is saved under “1 · THE PIECE”: ${pieces.length} piece(s). Only the destination country is required.`) : tariffFailText("PIECES", t)}</span>
          </div>
        </div>
      )}

      {msg && <p className={`note ${msg.good ? "okn" : "risk"}`} role="status" style={{ marginTop: 8 }}>{msg.text}</p>}

      {running && (
        <div className="wl-wait" role="status" aria-live="polite" style={{ marginTop: 10 }}>
          <span className="wl-spin" aria-hidden />
          <div>
            <b>{sec < 25 ? t("Clasificando las piezas…", "Classifying the pieces…") : sec < 90 ? t("Buscando restricciones del país de destino…", "Looking up the destination country's restrictions…") : t("Revisando transporte y exportación…", "Checking transport and export…")}</b>
            <div className="src">{t(`Tiempo: ${mm}:${ss}. Suele tardar de 1 a 3 minutos. Puedes seguir trabajando en la Necesidad.`, `Time: ${mm}:${ss}. It usually takes 1 to 3 minutes. You can keep working on the Need.`)}</div>
          </div>
        </div>
      )}

      {check?.status === "FAILED" && (
        <p className="note risk" role="status" style={{ marginTop: 8 }}>
          <b>{tariffFailText(check.failCode, t)}</b>{check.failNote ? ` ${check.failNote}` : ""} {t("Puedes revisar otra vez.", "You can check again.")}
        </p>
      )}

      {res && check && (
        <div className="duty-res tar-res">
          <div className="duty-meta">
            <b>{t("Resultado", "Result")}: {check.input.from ? `${cn(check.input.from)} → ` : ""}{cn(check.input.to)}</b>
            <span className="src">{t(`Revisión de ${check.userName} · ${day(check.startedAt)}`, `Check by ${check.userName} · ${day(check.startedAt)}`)}</span>
          </div>
          {res.summary && <p className="duty-sum">{res.summary}</p>}

          {res.pieces.length > 0 && (
            <div className="tscroll"><table className="tar-pieces">
              <thead><tr><th>{t("Pieza", "Piece")}</th><th>{t("Posición arancelaria", "Tariff heading")}</th><th>{t("Qué cubre", "What it covers")}</th><th>{t("Fabricado en", "Made in")}</th></tr></thead>
              <tbody>
                {res.pieces.map((p) => {
                  const mine = check.input.pieces.find((x) => x.n === p.n);
                  return (
                    <tr key={p.n}>
                      <td><b>{p.n}. {mine?.code || t("Sin número", "No number")}</b><span className="src block">{mine?.description?.slice(0, 90)}</span></td>
                      <td>
                        <span className="mono val">{p.nationalCode ?? p.hsCode ?? t("sin determinar", "not determined")}</span>
                        <span className="src block">{p.nationalCode ? t(`línea de ${cn(check.input.to)}, vista en el arancel`, `${cn(check.input.to)}'s line, seen on the schedule`) : p.hsCode ? t("6 dígitos: los demás los confirma la agencia de aduana", "6 digits: the customs broker confirms the rest") : ""}</span>
                      </td>
                      <td>{p.heading ?? "—"}{p.hsNote && <span className="src block">{t("Qué lo decide", "What decides it")}: {p.hsNote}</span>}</td>
                      <td>{p.madeIn ? cn(p.madeIn) : t("sin determinar", "not determined")}{p.madeIn && p.madeInBasis === "ASSUMED" && <span className="src block">{t("supuesto de la IA: confírmalo", "assumed by the AI: confirm it")}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table></div>
          )}

          {byArea(res.findings).map(({ area, items }) => (
            <div key={area.k} className="tar-area">
              <div className="tar-area-h"><b>{t(area.es, area.en).toUpperCase()}</b><span className="src">{t(area.hintEs, area.hintEn)}</span></div>
              {items.length === 0 ? <p className="note attn" style={{ margin: 0 }}>{t("La IA no reportó nada en este punto: no se puede dar por revisado.", "The AI reported nothing on this point: it cannot be taken as checked.")}</p> : items.map((f, n) => (
                <div key={n} className={`tar-f ${levelTone(f.level)}`}>
                  <div className="tar-f-h">
                    <span className={`sig ${levelTone(f.level)}`}>{levelLabel(f.level, t)}</span>
                    <b>{f.title}</b>{f.piece > 0 && <span className="src">{t("pieza", "piece")} {f.piece}</span>}
                    <span className="grow" />
                    {f.level !== "NONE" && <span className={`duty-conf ${f.confidence.toLowerCase()}`} title={dutyConfidenceWhy(f.confidence, t)}>{dutyConfidenceLabel(f.confidence, t)}</span>}
                  </div>
                  <p>{f.detail}</p>
                  {f.action && <p className="tar-act"><b>{t("Qué hacer", "What to do")}:</b> {f.action}</p>}
                  <p className="src">
                    {t("Fuente", "Source")}: {f.sources.length ? f.sources.map((s, i) => {
                      const host = (() => { try { return new URL(s.url).hostname.replace(/^www\./, ""); } catch { return s.url; } })();
                      return <span key={i} className="duty-src"><a href={s.url} target="_blank" rel="noopener noreferrer">{host}</a>{s.official ? ` (${t("oficial", "official")})` : ""}{!s.seen ? ` (${t("enlace sin comprobar", "link not verified")})` : ""}</span>;
                    }) : t("la IA no entregó una página para este dato.", "the AI gave no page for this fact.")}
                  </p>
                </div>
              ))}
            </div>
          ))}

          {res.warnings.length > 0 && (
            <div className="note attn" style={{ margin: 0 }}>
              <b>{t("Lo que puede cambiar el resultado", "What could change the result")}</b>
              <ul>{res.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
            </div>
          )}
          {res.questions.length > 0 && (
            <div className="src">
              <b>{t("Preguntas para el proveedor o el cliente", "Questions for the supplier or the customer")}:</b>
              <ul>{res.questions.map((w, i) => <li key={i}>{w}</li>)}</ul>
            </div>
          )}

          <div className="tar-confirm">
            {check.confirmedAt ? (
              <p style={{ margin: 0 }}>
                <span className="sig ok">{t("Revisada", "Reviewed")}</span> {t(`por ${check.confirmedBy} · ${day(check.confirmedAt)}`, `by ${check.confirmedBy} · ${day(check.confirmedAt)}`)}{check.confirmedNote ? ` · ${check.confirmedNote}` : ""}
                {editable && <> <button type="button" className="link small" onClick={() => confirm(true)} disabled={busy}>{t("Quitar la marca", "Remove the mark")}</button></>}
              </p>
            ) : editable ? (
              <>
                <label>{t("Cuando lo confirmes con la agencia de aduana o el transportador, anótalo aquí (opcional)", "Once you confirm it with the customs broker or the carrier, note it here (optional)")}
                  <input value={note} maxLength={500} onChange={(e) => setNote(e.currentTarget.value)} placeholder={t("Ej.: la agencia confirmó 8532.25.00.00, no requiere registro", "E.g.: the broker confirmed 8532.25.00.00, no registration needed")} />
                </label>
                <button type="button" className="btn secondary" onClick={() => confirm(false)} disabled={busy}>{t("Marcar como revisada", "Mark as reviewed")}</button>
              </>
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
}
