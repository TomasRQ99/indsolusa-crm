"use client";

import { useRef, useState } from "react";
import type { ProformaRead, PieceCheck } from "@/lib/proforma-read";
import { readProformaForSheet } from "@/app/(app)/deals/proforma-actions";

// "Llenar con IA" at the top of the cost sheet (owner, 2026-11-30). It lives INSIDE the sheet's form, so nothing
// here has a `name` and every button is type="button". The AI reads the supplier's proforma (or a carrier's
// quote); SOLU shows what it read with its own checks; the person ticks what to use and the sheet's boxes are
// filled. The sheet is saved by the person, as always.

/** The pieces handed to the rows of the sheet (ProductRows listens for this on window). */
export type PiecesEvent = { form: HTMLFormElement; pieces: { code: string; desc: string; qty: number; cost: number }[] };
export const PIECES_EVENT = "solu:pieces";
export const CURRENCY_EVENT = "solu:currency";

export function SheetAiFill({ lang, dealId, saveLabel }: { lang: "ES" | "EN"; dealId: string; saveLabel: string }) {
  const en = lang === "EN";
  const t = (es: string, e: string) => (en ? e : es);
  const box = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ good: boolean; text: string } | null>(null);
  const [read, setRead] = useState<ProformaRead | null>(null);
  const [on, setOn] = useState<Record<string, boolean>>({});
  const nf = (n: number) => new Intl.NumberFormat(en ? "en-US" : "es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
  const is = (k: string) => on[k] !== false;
  const flip = (k: string) => setOn((o) => ({ ...o, [k]: !is(k) }));

  const failText = (reason: string, note?: string) => ({
    OFF: t("La inteligencia artificial todavía no está conectada: pídele a Gerencia que la active en ADMINISTRACIÓN → Inteligencia artificial. Mientras tanto llena la hoja a mano.", "The AI is not connected yet: ask Management to turn it on under ADMINISTRATION → Artificial intelligence. Meanwhile fill the sheet by hand."),
    CAP: t("Se alcanzó el tope mensual de la inteligencia artificial.", "The AI's monthly cap was reached."),
    EMPTY: t("Adjunta el documento o pega el texto del correo del proveedor antes de leer.", "Attach the document or paste the text of the supplier's email before reading."),
    TYPE: t("Ese tipo de archivo no se puede leer. Sirven PDF, JPG, PNG y WEBP. Si es un Excel o un Word, guárdalo como PDF o pega su texto.", "That kind of file cannot be read. PDF, JPG, PNG and WEBP work. If it is an Excel or Word file, save it as PDF or paste its text."),
    BIG: t("El archivo pesa más de 10 MB. Usa uno más liviano o pega el texto.", "The file is over 10 MB. Use a lighter one or paste the text."),
    REFUSED: t("La IA no quiso leer este documento.", "The AI declined to read this document."),
  }[reason] ?? `${t("La IA no pudo leer el documento. Intenta otra vez o llena la hoja a mano.", "The AI could not read the document. Try again or fill the sheet by hand.")}${note ? ` (${note})` : ""}`);

  async function go() {
    setMsg(null);
    const file = fileRef.current?.files?.[0] ?? null;
    if (!file && text.trim().length < 20) { setMsg({ good: false, text: failText("EMPTY") }); return; }
    const fd = new FormData();
    if (file) fd.set("file", file);
    if (text.trim()) fd.set("text", text.trim());
    setBusy(true);
    const r = await readProformaForSheet(dealId, fd).catch(() => null);
    setBusy(false);
    if (!r) { setMsg({ good: false, text: failText("FAIL") }); return; }
    if (!r.ok) { setMsg({ good: false, text: failText(r.reason, r.note) }); return; }
    setOn({});
    setRead(r.read);
    if (r.read.kind === "OTHER" && !r.read.pieces.length && !r.read.freight) setMsg({ good: false, text: t("Este documento no parece una cotización de proveedor ni de transporte: no hay nada que pasar a la hoja.", "This document does not look like a supplier or freight quote: there is nothing to put on the sheet.") });
  }

  const form = () => box.current?.closest("form") ?? null;
  const put = (name: string, value: string, scope: ParentNode | null = form()) => {
    const el = scope?.querySelector<HTMLInputElement>(`input[name="${name}"]`) ?? null;
    if (!el) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.classList.add("duty-set");
    return true;
  };

  function use() {
    const f = form();
    if (!read || !f) return;
    const done: string[] = [], elsewhere: string[] = [];
    const pieces = read.pieces.filter((_, n) => is(`p${n}`)).map((p) => ({ code: p.code, desc: p.description, qty: p.qty, cost: p.unitPrice }));
    if (pieces.length) {
      window.dispatchEvent(new CustomEvent<PiecesEvent>(PIECES_EVENT, { detail: { form: f, pieces } }));
      done.push(t(`${pieces.length} pieza(s) con su precio de proveedor`, `${pieces.length} piece(s) with their supplier price`));
    }
    if (read.currency && is("cur") && pieces.length) {
      window.dispatchEvent(new CustomEvent(CURRENCY_EVENT, { detail: { form: f, code: read.currency } }));
      done.push(t(`moneda ${read.currency}`, `currency ${read.currency}`));
    }
    if (is("src") && read.kind !== "FREIGHT_QUOTE" && pieces.length && put("supplierSrc", read.sourceText)) done.push(t("de dónde sale el costo", "where the cost comes from"));
    const fr = read.freight;
    if (fr && is("fre") && fr.currency === "USD") {
      if (put("freightCost", fr.amount.toFixed(2))) done.push(t(`envío USD ${nf(fr.amount)}`, `shipping USD ${nf(fr.amount)}`));
      if (fr.days > 0 && put("transitDays", String(fr.days))) done.push(t(`${fr.days} días de transporte`, `${fr.days} transit days`));
      put("freightSrc", [fr.carrier, fr.service, read.kind === "FREIGHT_QUOTE" ? read.sourceText : t("según la proforma", "per the proforma")].filter(Boolean).join(" · ").slice(0, 200));
    }
    // Lead time and validity live in other blocks of the quote, each with its own save button.
    const page = (name: string, value: string) => { let hit = false; document.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`).forEach((el) => { if (f.contains(el) || el.closest(".qa-row") || el.value.trim()) return; const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set; setter?.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); el.classList.add("duty-set"); hit = true; }); return hit; };
    if (is("lead") && read.leadMinDays != null && read.leadMaxDays != null) { const a = page("leadMinDays", String(read.leadMinDays)), b = page("leadMaxDays", String(read.leadMaxDays)); if (a || b) elsewhere.push(t("tiempo de entrega", "lead time")); }
    if (is("valid") && read.validUntil && page("supplierValidUntil", read.validUntil)) elsewhere.push(t("vigencia del proveedor", "supplier validity"));
    if (!done.length && !elsewhere.length) { setMsg({ good: false, text: t("No hay nada marcado que se pueda pasar a esta hoja.", "Nothing ticked can be put on this sheet.") }); return; }
    setMsg({ good: true, text: [
      done.length ? t(`Listo, se escribió en la hoja: ${done.join(" · ")}. Revisa los valores y oprime «${saveLabel}» para dejarlos guardados.`, `Done, written on the sheet: ${done.join(" · ")}. Check the values and press “${saveLabel}” to keep them.`) : "",
      elsewhere.length ? t(`También se escribió ${elsewhere.join(" y ")} en su bloque de esta página, donde estaba vacío: se guarda con el botón de ese bloque.`, `Also written in its own block of this page, where it was empty: ${elsewhere.join(" and ")}. It is saved with that block's button.`) : "",
    ].filter(Boolean).join(" ") });
  }

  const badge = (c: PieceCheck, what: string) => c === "SEEN"
    ? <span className="aif-ok" title={t(`SOLU encontró ${what} en el texto del documento.`, `SOLU found ${what} in the document's text.`)}>✓</span>
    : c === "NOT_SEEN"
      ? <span className="aif-no" title={t(`SOLU no encontró ${what} en el texto del documento: compáralo con el original.`, `SOLU did not find ${what} in the document's text: compare it with the original.`)}>?</span>
      : null;
  const doubts = read ? read.pieces.filter((p) => p.codeCheck === "NOT_SEEN" || p.priceCheck === "NOT_SEEN" || p.sumOff).length : 0;

  return (
    <div ref={box} className="aif" id="llenar-ia">
      <div className="duty-h">
        <b>{t("Llenar con IA", "Fill in with AI")}</b>
        <span className="src">{t("Adjunta la proforma o cotización del proveedor (PDF o foto), o una cotización del transportador (pantallazo de DHL, FedEx, UPS), o pega el correo del proveedor. La IA la lee y SOLU te propone las piezas con su precio, la moneda, el envío y los días. Nada se escribe hasta que lo aceptes, y el documento no se guarda.", "Attach the supplier's proforma or quote (PDF or photo), or a carrier's quote (a screenshot from DHL, FedEx, UPS), or paste the supplier's email. The AI reads it and SOLU proposes the pieces with their price, the currency, shipping and days. Nothing is written until you accept it, and the document is not stored.")}</span>
      </div>
      <div className="aif-in">
        <label>{t("Documento (PDF, JPG, PNG)", "Document (PDF, JPG, PNG)")}
          <input ref={fileRef} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" aria-label={t("Documento del proveedor o del transportador", "Supplier's or carrier's document")} />
        </label>
        <label>{t("O pega aquí el texto del correo", "Or paste the email's text here")}
          <textarea rows={2} value={text} maxLength={20000} onChange={(e) => setText(e.currentTarget.value)} placeholder={t("Ej.: Estimados, cotizamos 2 und. ref. 97722156 a EUR 1.450,00 c/u, entrega 4-6 semanas…", "E.g.: Dear all, we quote 2 pcs ref. 97722156 at EUR 1,450.00 each, delivery 4-6 weeks…")} />
        </label>
      </div>
      <div className="duty-go">
        <button type="button" className="btn" onClick={go} disabled={busy}>{read ? t("Leer otro documento con IA", "Read another document with AI") : t("Leer con IA", "Read with AI")}</button>
        {busy && <span className="wl-wait" role="status"><span className="wl-spin" aria-hidden /><span className="src">{t("Leyendo el documento… suele tardar menos de un minuto.", "Reading the document… it usually takes under a minute.")}</span></span>}
      </div>

      {msg && <p className={`note ${msg.good ? "okn" : "risk"}`} role="status" style={{ margin: 0 }}>{msg.text}</p>}

      {read && (read.pieces.length > 0 || read.freight) && (
        <div className="duty-res">
          <div className="duty-meta">
            <b>{t("Lo que SOLU leyó", "What SOLU read")}: {read.sourceText}</b>
            <span className="src">{read.basis === "IMAGE"
              ? t("Es una imagen (o un PDF escaneado): SOLU no tiene un texto contra el cual comprobar los números. Compáralos con el original antes de usarlos.", "It is an image (or a scanned PDF): SOLU has no text to check the numbers against. Compare them with the original before using them.")
              : t("SOLU buscó cada número de pieza y cada precio en el texto del documento: ✓ lo encontró tal cual; ? no lo encontró, compáralo con el original.", "SOLU looked for each part number and each price in the document's text: ✓ found as is; ? not found, compare it with the original.")}</span>
          </div>
          {read.pieces.length > 0 && (
            <table className="aif-t">
              <thead><tr><th /><th>{t("Número de pieza", "Part number")}</th><th>{t("Descripción", "Description")}</th><th className="r">{t("Cant.", "Qty")}</th><th className="r">{t("Precio unit.", "Unit price")} {read.currency}</th><th className="r">{t("Total", "Total")}</th></tr></thead>
              <tbody>
                {read.pieces.map((p, n) => (
                  <tr key={n} className={p.sumOff || p.codeCheck === "NOT_SEEN" || p.priceCheck === "NOT_SEEN" ? "doubt" : undefined}>
                    <td><input type="checkbox" checked={is(`p${n}`)} onChange={() => flip(`p${n}`)} aria-label={t(`Usar la pieza ${n + 1}`, `Use piece ${n + 1}`)} /></td>
                    <td className="mono">{p.code || "—"} {badge(p.codeCheck, t("este número de pieza", "this part number"))}</td>
                    <td>{p.description}</td>
                    <td className="r">{p.qty}</td>
                    <td className="r mono">{p.unitPrice > 0 ? nf(p.unitPrice) : "—"} {badge(p.priceCheck, t("este precio", "this price"))}</td>
                    <td className="r mono">{p.lineTotal > 0 ? nf(p.lineTotal) : nf(p.qty * p.unitPrice)}{p.sumOff && <small>{t(`cantidad × precio da ${nf(p.qty * p.unitPrice)}`, `quantity × price gives ${nf(p.qty * p.unitPrice)}`)}</small>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {read.pieces.length > 0 && (
            <p className="src" style={{ margin: 0 }}>
              {t(`Las piezas suman ${read.currency} ${nf(read.piecesSum)}.`, `The pieces add up to ${read.currency} ${nf(read.piecesSum)}.`)}{" "}
              {read.subtotal > 0 && (read.subtotalOff
                ? <b className="risk-t">{t(`El documento dice ${nf(read.subtotal)}: no coincide. Revisa si falta una línea o un descuento.`, `The document says ${nf(read.subtotal)}: it does not match. Check for a missing line or a discount.`)}</b>
                : t("Coincide con el subtotal del documento.", "It matches the document's subtotal."))}{" "}
              {t("Al usarlas: la pieza que ya está en la hoja con el mismo número recibe su precio; las demás se agregan como filas nuevas.", "On use: a piece already on the sheet with the same number gets its price; the others are added as new rows.")}
            </p>
          )}
          {doubts > 0 && <p className="note attn" style={{ margin: 0 }}>{t(`${doubts} línea(s) con dudas (resaltadas): compáralas con el documento antes de usarlas.`, `${doubts} line(s) with doubts (highlighted): compare them with the document before using them.`)}</p>}
          <div className="aif-more">
            {read.pieces.length > 0 && !read.currency && <p className="note attn" style={{ margin: 0 }}>{t("El documento no dice en qué moneda están los precios: elige la moneda del proveedor en la hoja.", "The document does not say which currency the prices are in: choose the supplier's currency on the sheet.")}</p>}
            {read.pieces.length > 0 && read.currency && <label><input type="checkbox" checked={is("cur")} onChange={() => flip("cur")} /><span>{t("Moneda del proveedor", "Supplier's currency")}: <b>{read.currency}</b></span></label>}
            {read.pieces.length > 0 && <label><input type="checkbox" checked={is("src")} onChange={() => flip("src")} /><span>{t("¿De dónde sale el costo?", "Where is the cost from?")}: <b>{read.sourceText}</b></span></label>}
            {read.freight && (read.freight.currency === "USD"
              ? <label><input type="checkbox" checked={is("fre")} onChange={() => flip("fre")} /><span>{t("Envío", "Shipping")}: <b>USD {nf(read.freight.amount)}</b> {badge(read.freight.check, t("este valor", "this amount"))}{[read.freight.carrier, read.freight.service].filter(Boolean).length ? ` · ${[read.freight.carrier, read.freight.service].filter(Boolean).join(" ")}` : ""}{read.freight.days > 0 ? ` · ${read.freight.days} ${t("días de transporte", "transit days")}` : ""}</span></label>
              : <p className="note attn" style={{ margin: 0 }}>{t(`El envío está en ${read.freight.currency || "otra moneda"}: ${nf(read.freight.amount)}. La fila «Envío» va en USD: conviértelo y escríbelo a mano.`, `Shipping is in ${read.freight.currency || "another currency"}: ${nf(read.freight.amount)}. The “Shipping” row is in USD: convert it and type it by hand.`)}</p>)}
            {read.leadMinDays != null && read.leadMaxDays != null && <label><input type="checkbox" checked={is("lead")} onChange={() => flip("lead")} /><span>{t("Tiempo de entrega del proveedor", "Supplier's lead time")}: <b>{read.leadMinDays === read.leadMaxDays ? `${read.leadMinDays}` : `${read.leadMinDays} ${t("a", "to")} ${read.leadMaxDays}`} {t("días", "days")}</b>{read.leadText ? ` («${read.leadText}»)` : ""}<small>{t("Es el plazo del proveedor, sin el transporte. Se escribe en «Tiempo de entrega» si está vacío: súmale los días de transporte.", "It is the supplier's time, without transport. It is written under “Lead time” if empty: add the transit days.")}</small></span></label>}
            {read.validUntil && <label><input type="checkbox" checked={is("valid")} onChange={() => flip("valid")} /><span>{t("Vigencia del proveedor hasta", "Supplier validity until")}: <b>{read.validUntil}</b></span></label>}
            {(read.paymentTerms || read.incoterm) && <p className="src" style={{ margin: 0 }}>{read.paymentTerms ? `${t("Forma de pago", "Payment terms")}: ${read.paymentTerms}. ` : ""}{read.incoterm ? `Incoterm: ${read.incoterm}. ` : ""}{t("Solo para que lo tengas a la vista: no se pasa a ninguna casilla.", "For your reference only: it is not put in any box.")}</p>}
          </div>
          {read.notes.length > 0 && (
            <div className="note attn" style={{ margin: 0 }}>
              <b>{t("Notas de la lectura", "Reading notes")}</b>
              <ul>{read.notes.map((w, i) => <li key={i}>{w}</li>)}</ul>
            </div>
          )}
          <div className="duty-go">
            <button type="button" className="btn" onClick={use}>{t("Usar lo marcado", "Use what is ticked")}</button>
            <span className="src">{t("Desmarca lo que no quieras. Después puedes corregir cualquier casilla a mano.", "Untick what you do not want. You can still correct any box by hand afterwards.")}</span>
          </div>
        </div>
      )}
    </div>
  );
}
