"use client";

import { useEffect, useRef, useState } from "react";
import { ESAGARA_MAX_PCT } from "@/lib/cost-lines";
import { countryName } from "@/lib/customer-fields";
import { esagaraForUnit, sheetSplits, type SheetCosts } from "@/lib/price-split";
import { priceConfidenceLabel, priceConfidenceWhy, priceFailText, priceKindLabel, type PriceView } from "@/lib/price-market";
import type { PriceBlock } from "@/lib/price-study";
import type { ToolStatus } from "@/lib/sheet-tools";
import { priceStudyState, startPriceStudy } from "@/app/(app)/deals/price-actions";
import { CountryPicker } from "./CountryPicker";

// «Investigar el precio de mercado» in the cost sheet's «Herramientas» panel (owner, 2026-12-29): the AI looks up
// what the piece sells for, SOLU puts each price beside what the piece costs us and says what Eságara each one would
// leave, and offers to set the Eságara so the piece sells at the price the person chooses.
//
// It lives INSIDE the sheet's form, so nothing here has a `name` (it is not part of what the sheet saves) and every
// button is type="button". The only thing it writes is the sheet's «Eságara que quieres ganar» box, when the person
// asks for it; the person then saves the sheet as always. The money is worked out here, from the sheet's own boxes:
// the AI is never told what the piece costs us.

type Live = {
  costs: SheetCosts;
  /** The customer's document shows the piece alone (shipping, duties and packing on rows of their own). */
  split: boolean;
  /** The Eságara box is on the sheet: the price can still be changed. */
  canAdjust: boolean;
  /** Every piece of the sheet has its cost. */
  costed: boolean;
  /** The researched piece's row: what the supplier charges per unit in USD, and the price per unit it shows today. */
  unitCost: number | null; unitNow: number | null;
};

const num = (s: unknown) => { const n = Number(String(s ?? "").trim().replace(",", ".")); return Number.isFinite(n) && n > 0 ? n : 0; };
const wait = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

export function PriceStudy({ lang, dealId, quoteId, block, saveLabel, embedded, onStatus }: {
  lang: "ES" | "EN"; dealId: string; quoteId?: string | null; block: PriceBlock;
  /** The name of the sheet's save button, to say what is left to do after adjusting. */
  saveLabel: string;
  /** Inside the sheet's «Herramientas» panel: the panel already has the title. */
  embedded?: boolean; onStatus?: (s: ToolStatus) => void;
}) {
  const en = lang === "EN";
  const t = (es: string, e: string) => (en ? e : es);
  const box = useRef<HTMLDivElement>(null);
  const was = block.last?.input ?? null;
  const [pieceId, setPieceId] = useState(() => (was && block.pieces.some((p) => p.id === was.pieceId) ? was.pieceId : block.pieces[0]?.id ?? ""));
  const [unit, setUnit] = useState(was?.unit ?? "");
  const [brand, setBrand] = useState(was?.brand ?? "");
  const [country, setCountry] = useState(block.country);
  const [odd, setOdd] = useState("");
  const [details, setDetails] = useState(was?.details ?? "");
  const [study, setStudy] = useState<PriceView | null>(block.last);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ good: boolean; text: string } | null>(null);
  const [sec, setSec] = useState(0);
  const [live, setLive] = useState<Live | null>(null);
  /** The price per unit the person wants to sell at (typed, or the middle of the suggested range). */
  const [aim, setAim] = useState("");
  const nf = (n: number) => new Intl.NumberFormat(en ? "en-US" : "es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
  const cn = (c: string | null | undefined) => (c ? countryName(c, !en) || c : "");
  const day = (iso: string | null) => (iso ? new Intl.DateTimeFormat(en ? "en-US" : "es-CO", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)) : "");
  const running = study?.status === "RUNNING";
  const res = study?.status === "DONE" ? study.result : null;
  /** The piece the numbers on screen are about: the researched one while a result is shown. */
  const shownId = res && study ? study.input.pieceId : pieceId;

  // What the sheet says right now (typed, not yet saved): its costs, and the row of the piece.
  useEffect(() => {
    const form = box.current?.closest("form");
    if (!form) return;
    const val = (name: string) => num((form.elements.namedItem(name) as HTMLInputElement | null)?.value);
    const read = () => {
      const cur = (form.elements.namedItem("costCurrency") as HTMLSelectElement | null)?.value ?? "USD";
      const rate = cur === "USD" ? 1 : val("fxRate") || 1;
      const c2 = (n: number) => Math.round(n * 100) / 100;
      const costs: SheetCosts = { supplierUsd: c2(val("supplierCost") * rate), freight: val("freightCost"), tax: val("taxCost"), customs: val("customsCost"), packing: val("packingCost"), wire: val("wireCost"), misc: val("miscCost"), credit: val("creditAmount") };
      const canAdjust = !!form.elements.namedItem("esagaraPct");
      const noSplit = !!(form.elements.namedItem("noSplit") as HTMLInputElement | null)?.checked;
      const split = canAdjust && !noSplit && sheetSplits(costs);
      const rows = [...form.querySelectorAll<HTMLElement>(".liq-prod .liq-prow[data-real='1']")];
      const row = rows.find((r) => r.dataset.id === shownId) ?? (rows.length === 1 && block.pieces.length <= 1 ? rows[0] : null);
      const next: Live = {
        costs, split, canAdjust, costed: rows.length > 0 && rows.every((r) => num(r.dataset.cost) > 0),
        unitCost: row && num(row.dataset.cost) > 0 ? c2(num(row.dataset.cost) * rate) : null,
        unitNow: row && num(row.dataset.unit) > 0 ? num(row.dataset.unit) : null,
      };
      setLive((o) => (o && JSON.stringify(o) === JSON.stringify(next) ? o : next));
    };
    read();
    form.addEventListener("input", read);
    form.addEventListener("change", read);
    const iv = window.setInterval(read, 1000);
    return () => { form.removeEventListener("input", read); form.removeEventListener("change", read); window.clearInterval(iv); };
  }, [shownId, block.pieces.length]);

  // While a research runs: the clock, and a question to the server every few seconds.
  useEffect(() => {
    if (!running || !study) return;
    const started = new Date(study.startedAt).getTime();
    const clock = () => setSec(Math.max(0, Math.round((Date.now() - started) / 1000)));
    clock();
    const tick = window.setInterval(clock, 1000);
    let alive = true;
    const poll = window.setInterval(async () => {
      const v = await priceStudyState(study.id).catch(() => null);
      if (alive && v && v.status !== "RUNNING") setStudy(v);
    }, 4000);
    return () => { alive = false; window.clearInterval(tick); window.clearInterval(poll); };
  }, [running, study]);

  // A new result brings its suggested price: the middle of the range, ready to adjust.
  const sugLow = res?.low ?? null, sugHigh = res?.high ?? null;
  useEffect(() => { setAim(sugLow != null && sugHigh != null ? ((sugLow + sugHigh) / 2).toFixed(2) : ""); }, [study?.id, sugLow, sugHigh]);

  // What the panel shows on this tool's closed row.
  const statusText = running ? t("Investigando precios…", "Researching prices…")
    : study?.status === "FAILED" ? t("La última investigación no se completó", "The last research did not finish")
    : res ? (res.low != null && res.high != null ? t(`Precio sugerido: USD ${nf(res.low)} a ${nf(res.high)} por unidad`, `Suggested price: USD ${nf(res.low)} to ${nf(res.high)} per unit`) : t(`Resultado listo: ${res.sources.length} ${res.sources.length === 1 ? "precio encontrado" : "precios encontrados"}`, `Result ready: ${res.sources.length} ${res.sources.length === 1 ? "price found" : "prices found"}`))
    : null;
  const statusTone = running ? "run" : study?.status === "FAILED" ? "fail" : "done";
  useEffect(() => { onStatus?.(statusText ? { tone: statusTone, text: statusText } : null); }, [statusText, statusTone]); // eslint-disable-line react-hooks/exhaustive-deps

  async function start() {
    setMsg(null);
    if (odd) { setMsg({ good: false, text: t(`«${odd}» no está en la lista de países: elige uno o agrégalo a la lista.`, `“${odd}” is not on the country list: choose one or add it to the list.`) }); return; }
    if (!block.pieces.length) { setMsg({ good: false, text: priceFailText("PIECES", t) }); return; }
    setBusy(true);
    const r = await startPriceStudy(dealId, quoteId ?? null, { pieceId, unit, brand, country, details }).catch(() => null);
    setBusy(false);
    if (!r) { setMsg({ good: false, text: t("No se pudo iniciar la investigación. Intenta otra vez.", "The research could not be started. Try again.") }); return; }
    if (!r.ok) {
      setMsg({ good: false, text: r.reason === "OFF"
        ? t("La inteligencia artificial todavía no está conectada: pídele a Gerencia que la active en ADMINISTRACIÓN → Inteligencia artificial.", "The AI is not connected yet: ask Management to turn it on under ADMINISTRATION → Artificial intelligence.")
        : priceFailText(r.reason, t) });
      return;
    }
    setStudy(r.study);
  }

  // Eságara % that a price per unit would leave on this sheet (null = it cannot be worked out yet).
  const pctAt = (price: number | null) => (live && live.unitCost != null && price != null && live.costed ? esagaraForUnit(live.unitCost, live.costs, price, live.split) : null);
  const pctText = (p: number | null) => (p == null ? "—" : `${nf(p)} %`);
  const pctTone = (p: number | null) => (p == null ? "" : p < 0 ? " neg" : "");
  const aimN = num(aim);
  const aimPct = pctAt(aimN > 0 ? aimN : null);

  /** Writes the Eságara that leaves the piece at the price asked, and says what the sheet shows afterwards. */
  async function adjust() {
    setMsg(null);
    const form = box.current?.closest("form");
    const el = form?.elements.namedItem("esagaraPct") as HTMLInputElement | null;
    if (!form || !el || !live) return;
    if (!(aimN > 0)) { setMsg({ good: false, text: t("Escribe el precio por unidad al que quieres vender.", "Type the price per unit you want to sell at.") }); return; }
    if (live.unitCost == null || !live.costed) { setMsg({ good: false, text: t("Falta el precio del proveedor de alguna pieza: escríbelo en la hoja y vuelve a ajustar.", "The supplier's price of a piece is missing: type it on the sheet and adjust again.") }); return; }
    let pct = pctAt(aimN);
    if (pct == null) { setMsg({ good: false, text: t("Todavía no se puede calcular: revisa los costos de la hoja.", "It cannot be worked out yet: check the sheet's costs.") }); return; }
    if (pct < 0) { setMsg({ good: false, text: t(`A USD ${nf(aimN)} por unidad se vendería por debajo de lo que cuesta: la Eságara no se cambió. Sube el precio o revisa los costos.`, `At USD ${nf(aimN)} per unit it would sell below what it costs: the Eságara was not changed. Raise the price or check the costs.`) }); return; }
    if (pct > ESAGARA_MAX_PCT) { setMsg({ good: false, text: t(`Ese precio pide una Eságara mayor a ${ESAGARA_MAX_PCT} %, que la hoja no acepta: escribe el precio directamente en «Precio de venta».`, `That price needs an Eságara above ${ESAGARA_MAX_PCT} %, which the sheet does not accept: type the price directly under “Sale price”.`) }); return; }
    setBusy(true);
    const rowUnit = () => num(form.querySelector<HTMLElement>(`.liq-prod .liq-prow[data-id="${shownId}"]`)?.dataset.unit ?? form.querySelector<HTMLElement>(".liq-prod .liq-prow[data-real='1']")?.dataset.unit);
    let got = 0;
    // Unit prices go to the cent, so the first Eságara can land a cent off: it is corrected up to twice.
    for (let k = 0; k < 3; k++) {
      el.value = pct.toFixed(4);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      await wait(180);
      got = rowUnit();
      if (!(got > 0) || Math.abs(got - aimN) < 0.005) break;
      const next: number = (1 - ((1 - pct / 100) * got) / aimN) * 100;
      if (!(next >= 0 && next <= ESAGARA_MAX_PCT) || Math.abs(next - pct) < 0.00005) break;
      pct = next;
    }
    setBusy(false);
    el.classList.add("duty-set");
    const shown = got > 0 ? got : aimN;
    setMsg({ good: true, text: t(
      `Listo: la Eságara quedó en ${nf(pct)} % y la pieza queda en USD ${nf(shown)} por unidad${live.split ? " (la pieza sola)" : ""}. El recuadro azul de la hoja ya muestra el precio de venta nuevo. Para dejarlo guardado, oprime «${saveLabel}».`,
      `Done: the Eságara is now ${nf(pct)} % and the piece comes to USD ${nf(shown)} per unit${live.split ? " (the piece alone)" : ""}. The sheet's blue box already shows the new sale price. To keep it, press “${saveLabel}”.`) });
  }

  const piece = block.pieces.find((p) => p.id === pieceId) ?? null;
  const asked = study?.input ?? null;
  const pieceName = (p: { n: number; code: string | null; description: string }) => `${p.n}. ${p.code ? `${p.code} · ` : ""}${p.description.slice(0, 70)}`;
  const mm = Math.floor(sec / 60), ss = String(sec % 60).padStart(2, "0");
  const nowPct = pctAt(live?.unitNow ?? null);
  const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };
  const noEnter = (e: React.KeyboardEvent) => { if (e.key === "Enter") e.preventDefault(); };

  return (
    <div ref={box} className="duty pst" id="precio-mercado">
      <div className="duty-h">
        {!embedded && <b>{t("Investigar el precio de mercado", "Research the market price")}</b>}
        <span className="src">{t("La IA busca en internet a cuánto se vende esta pieza: la misma, la marca original, equivalentes y opciones de bajo costo. SOLU pone cada precio al lado de lo que te cuesta, te dice qué Eságara dejaría y te propone a qué precio apuntar. Tú decides: nada cambia en la hoja hasta que oprimas «Ajustar la Eságara a este precio».", "The AI searches the internet for what this piece sells for: the same one, the original brand, equivalents and low-cost options. SOLU puts each price beside what it costs you, tells you what Eságara it would leave and proposes a price to aim for. You decide: nothing changes on the sheet until you press “Set the Eságara to this price”.")}</span>
      </div>

      <div className="duty-q">
        <label className="pst-wide">{t("Pieza que quieres investigar", "Piece to research")}
          {block.pieces.length > 1
            ? <select value={pieceId} onChange={(e) => setPieceId(e.currentTarget.value)}>{block.pieces.map((p) => <option key={p.id} value={p.id}>{pieceName(p)}</option>)}</select>
            : <span className="pst-piece">{piece ? pieceName(piece) : t("Todavía no hay piezas guardadas en esta hoja.", "There are no saved pieces on this sheet yet.")}</span>}
        </label>
        <label>{t("¿En qué unidad la vendes?", "What unit do you sell it in?")}
          <input value={unit} maxLength={120} onChange={(e) => setUnit(e.currentTarget.value)} onKeyDown={noEnter} placeholder={t("Ej.: rollo de 20 mm × 33 m", "E.g.: roll 20 mm × 33 m")} />
        </label>
        <label>{t("Marca (si la sabes)", "Brand (if you know it)")}
          <input value={brand} maxLength={80} onChange={(e) => setBrand(e.currentTarget.value)} onKeyDown={noEnter} placeholder={t("Opcional", "Optional")} />
        </label>
        <label>{t("País del cliente", "Customer's country")}
          <CountryPicker lang={lang} value={country} onChange={(c, typed) => { setCountry(c); setOdd(typed); }} emptyLabel={t("Sin país: Latinoamérica", "No country: Latin America")} label={t("País donde está el cliente", "Country where the customer is")} />
        </label>
        <label className="pst-wide">{t("Lo que sepas de más (opcional)", "Anything else you know (optional)")}
          <input value={details} maxLength={400} onChange={(e) => setDetails(e.currentTarget.value)} onKeyDown={noEnter} placeholder={t("Ej.: reemplaza la cinta de la marca X; el cliente compra unas 200 al año", "E.g.: it replaces brand X's tape; the customer buys about 200 a year")} />
        </label>
      </div>
      <div className="duty-go">
        <button type="button" className="btn" onClick={start} disabled={busy || running || !block.pieces.length}>{study ? t("Investigar otra vez con IA", "Research again with AI") : t("Investigar con IA", "Research with AI")}</button>
        <span className="src">{block.pieces.length
          ? t("Se investiga la pieza como está guardada en la hoja: si la cambiaste arriba, guarda primero. A la IA no se le dice cuánto te cuesta ni quién es el cliente.", "The piece is researched as it is saved on the sheet: if you changed it above, save first. The AI is not told what it costs you nor who the customer is.")
          : priceFailText("PIECES", t)}</span>
      </div>

      {msg && <p className={`note ${msg.good ? "okn" : "risk"}`} role="status" style={{ margin: 0 }}>{msg.text}</p>}

      {running && (
        <div className="wl-wait" role="status" aria-live="polite">
          <span className="wl-spin" aria-hidden />
          <div>
            <b>{sec < 25 ? t("Entendiendo la pieza…", "Understanding the piece…") : sec < 90 ? t("Buscando precios en distribuidores y fabricantes…", "Looking for prices at distributors and manufacturers…") : t("Pasando cada precio a la misma unidad…", "Converting every price to the same unit…")}</b>
            <div className="src">{t(`Tiempo: ${mm}:${ss}. Suele tardar de 1 a 3 minutos. Puedes ocultar este panel y seguir llenando la hoja.`, `Time: ${mm}:${ss}. It usually takes 1 to 3 minutes. You can hide this panel and keep filling the sheet.`)}</div>
          </div>
        </div>
      )}

      {study?.status === "FAILED" && (
        <p className="note risk" role="status" style={{ margin: 0 }}>
          <b>{priceFailText(study.failCode, t)}</b>{study.failNote ? ` ${study.failNote}` : ""} {t("No se cambió nada en la hoja. Puedes investigar otra vez.", "Nothing changed on the sheet. You can research again.")}
        </p>
      )}

      {res && study && asked && (
        <div className="duty-res">
          <div className="duty-meta">
            <b>{t("Resultado", "Result")}: {asked.code ? `${asked.code} · ` : ""}{asked.description.slice(0, 80)}</b>
            <span className="src">{t(`Investigación de ${study.userName} · ${day(study.startedAt)}${asked.country ? ` · cliente en ${cn(asked.country)}` : ""}`, `Research by ${study.userName} · ${day(study.startedAt)}${asked.country ? ` · customer in ${cn(asked.country)}` : ""}`)}</span>
          </div>
          {res.understood && <p className="duty-sum">{res.understood}</p>}
          <p className="src" style={{ margin: 0 }}>
            <b>{t("Todos los precios están en USD por", "Every price is in USD per")}:</b> {res.unit ?? asked.unit ?? t("unidad", "unit")}. {t("Son precios antes del envío internacional y de los impuestos de importación.", "They are prices before international freight and import duties.")}
          </p>

          <div className="pst-tw">
            <table className="pst-t">
              <thead>
                <tr><th>{t("Fuente", "Source")}</th><th>{t("Qué vende", "What it sells")}</th><th className="r">{t("USD por unidad", "USD per unit")}</th><th className="r">{t("Tu Eságara a ese precio", "Your Eságara at that price")}</th></tr>
              </thead>
              <tbody>
                {res.sources.map((s, i) => {
                  const p = pctAt(s.unitUsd);
                  return (
                    <tr key={i}>
                      <td>
                        <b>{s.name}</b>
                        <small><span className={`pst-kind ${s.kind.toLowerCase()}`}>{priceKindLabel(s.kind, t)}</span>{s.year ? ` · ${s.year}` : ""}</small>
                        <small>{s.url ? <><a href={s.url} target="_blank" rel="noopener noreferrer">{host(s.url)}</a>{!s.seen ? ` (${t("enlace sin comprobar", "link not verified")})` : ""}</> : t("sin página", "no page")}</small>
                      </td>
                      <td>
                        {s.product ?? "—"}
                        {s.priceText && <small>{t("Precio que muestra", "Price shown")}: {s.priceText}</small>}
                        {s.basis && <small>{s.basis}</small>}
                        {s.note && <small>{s.note}</small>}
                      </td>
                      <td className="r mono">{s.unitUsd != null ? nf(s.unitUsd) : "—"}</td>
                      <td className={`r mono${pctTone(p)}`}>{pctText(p)}{p != null && p < 0 && <small>{t("por debajo de tu costo", "below your cost")}</small>}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="pst-own">
                  <td colSpan={2}><b>{t("Lo que te cobra el proveedor", "What the supplier charges you")}</b><small>{t("por unidad, sin envío ni impuestos (tomado de la hoja)", "per unit, without freight or duties (taken from the sheet)")}</small></td>
                  <td className="r mono">{live?.unitCost != null ? nf(live.unitCost) : "—"}</td>
                  <td className="r">—</td>
                </tr>
                <tr className="pst-own">
                  <td colSpan={2}><b>{t("Tu precio de venta hoy", "Your sale price today")}</b><small>{live?.split ? t("por unidad, la pieza sola: como sale en el PDF del cliente", "per unit, the piece alone: as it comes out on the customer's PDF") : t("por unidad, con todo incluido (envío, impuestos, empaque)", "per unit, all-in (shipping, duties, packing)")}</small></td>
                  <td className="r mono">{live?.unitNow != null ? nf(live.unitNow) : "—"}</td>
                  <td className={`r mono${pctTone(nowPct)}`}>{pctText(nowPct)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          {live && live.unitCost == null && <p className="note attn" style={{ margin: 0 }}>{t("Esta pieza todavía no tiene el precio del proveedor en la hoja: escríbelo y la columna «Tu Eságara a ese precio» se llena sola.", "This piece has no supplier price on the sheet yet: type it and the “Your Eságara at that price” column fills in by itself.")}</p>}
          {live && live.unitCost != null && !live.costed && <p className="note attn" style={{ margin: 0 }}>{t("A otra pieza de la hoja le falta el precio del proveedor: hasta que lo escribas, SOLU no puede calcular la Eságara de cada precio.", "Another piece of the sheet is missing its supplier price: until you type it, SOLU cannot work out the Eságara of each price.")}</p>}
          {live && !live.split && live.unitNow != null && <p className="src" style={{ margin: 0 }}>{t("Ojo al comparar: tu precio lleva adentro el envío, los impuestos y los demás costos (al costo), y los del mercado no.", "Careful when comparing: your price has shipping, duties and the other costs inside it (at cost), and the market's do not.")}</p>}

          <div className="pst-rec">
            <div className="pst-rec-h">
              <b>{res.low != null && res.high != null ? t(`Precio al que conviene apuntar: USD ${nf(res.low)} a ${nf(res.high)} por unidad`, `Price worth aiming for: USD ${nf(res.low)} to ${nf(res.high)} per unit`) : t("La IA no encontró base suficiente para sugerir un precio", "The AI did not find enough to suggest a price")}</b>
              <span className={`duty-conf ${res.confidence.toLowerCase()}`} title={priceConfidenceWhy(res.confidence, t)}>{priceConfidenceLabel(res.confidence, t)}</span>
            </div>
            {res.marketLow != null && res.marketHigh != null && <span className="src">{t(`Las ofertas comparables del mercado van de USD ${nf(res.marketLow)} a USD ${nf(res.marketHigh)} por unidad.`, `Comparable offers in the market run from USD ${nf(res.marketLow)} to USD ${nf(res.marketHigh)} per unit.`)}</span>}
            {res.why && <p className="duty-sum">{res.why}</p>}
            {res.low != null && res.high != null && pctAt(res.low) != null && <span className="pst-leaves">{t(`En esta hoja, ese rango te deja una Eságara de ${nf(pctAt(res.low)!)} % a ${nf(pctAt(res.high)!)} %.`, `On this sheet, that range leaves you an Eságara of ${nf(pctAt(res.low)!)} % to ${nf(pctAt(res.high)!)} %.`)}</span>}
            <span className="src">{priceConfidenceWhy(res.confidence, t)}</span>
            {live?.canAdjust ? (
              <div className="pst-aim">
                <label>{t("Precio por unidad al que quieres vender (USD)", "Price per unit you want to sell at (USD)")}
                  <input type="number" min="0" step="0.01" inputMode="decimal" value={aim} onChange={(e) => setAim(e.currentTarget.value)} onKeyDown={noEnter} placeholder="0.00" />
                </label>
                <span className={`pst-aim-pct${pctTone(aimPct)}`}>{aimPct != null ? t(`Eságara: ${nf(aimPct)} %`, `Eságara: ${nf(aimPct)} %`) : ""}</span>
                <button type="button" className="btn" onClick={adjust} disabled={busy}>{t("Ajustar la Eságara a este precio", "Set the Eságara to this price")}</button>
              </div>
            ) : (
              <span className="src">{t("El precio de esta hoja ya está con el cliente: aquí solo se compara. Para cambiarlo, crea una revisión de la cotización.", "This sheet's price is already with the customer: here it is only compared. To change it, create a revision of the quote.")}</span>
            )}
            {live?.canAdjust && <span className="src">{live.split
              ? t("La Eságara va solo en el precio de las piezas, y todas ganan la misma: al ajustarla cambia el precio de todas las piezas. El envío, los impuestos y los demás costos no cambian: pasan al costo.", "The Eságara goes only in the pieces' price, and they all earn the same: adjusting it changes the price of every piece. Shipping, taxes and the other costs do not change: they pass at cost.")
              : t("Todas las piezas de la hoja ganan la misma Eságara: al ajustarla cambia el precio de todas. Los demás costos pasan al costo.", "Every piece of the sheet earns the same Eságara: adjusting it changes the price of all of them. The other costs pass at cost.")}</span>}
          </div>

          {res.watch.length > 0 && (
            <div className="note attn" style={{ margin: 0 }}>
              <b>{t("A tener en cuenta antes de cotizar", "Keep in mind before quoting")}</b>
              <ul>{res.watch.map((w, i) => <li key={i}>{w}</li>)}</ul>
            </div>
          )}
          {res.questions.length > 0 && (
            <div className="src">
              <b>{t("Preguntas que afinarían el precio", "Questions that would sharpen the price")}:</b>
              <ul>{res.questions.map((w, i) => <li key={i}>{w}</li>)}</ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
