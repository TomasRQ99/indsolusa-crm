"use client";

import { useEffect, useRef, useState } from "react";
import { ESAGARA_MAX_PCT, aloneForEsagara, pricesForEsagara, pricesKept, repriceByCost, saleForEsagara, typedPrice, typedPriceMoves } from "@/lib/cost-lines";
import { improvePieceText } from "@/app/(app)/deals/piece-ai";
import { PIECES_EVENT, type PiecesEvent } from "@/components/SheetAiFill";
import { applySplit, splitOf } from "@/lib/price-split";

// The products of the cost settlement sheet, one row each (owner, 2026-11-27): how many products the quote has is
// always in sight, another one is added right here, and each keeps what the supplier charges for it. The rows are
// saved with the sheet's own button. The sheet's "Productos" total (the read-only box named supplierCost in the same
// form) is the sum of the rows: this component writes it, so the currency helper and the live total follow it.
// Display only: the server reads the rows again and recalculates everything on save.

export type ProductRowIn = {
  id: string;
  qty: number;
  code: string | null;
  description: string;
  /** What the supplier charges per unit, in the supplier's currency. Null = not typed yet. */
  unitCost: number | null;
  /** Sale price per unit the product has today, in USD. */
  unitPrice: number;
  /** Already delivered in part: it can't be removed and its quantity stays. */
  locked?: boolean;
};

type Row = { key: string; id: string; qty: string; code: string; desc: string; cost: string; price: number; locked: boolean };

const numOf = (s: string) => { const n = Number(String(s).trim().replace(",", ".")); return Number.isFinite(n) && n > 0 ? n : 0; };

export function ProductRows({ lang, items, seeded, fixed, what }: {
  lang: "ES" | "EN";
  items: ProductRowIn[];
  /** The unit costs shown were spread by SOLU from an older total: the person should check them. */
  seeded?: boolean;
  /** The products are already with the customer: costs can still be corrected, products are not added or removed. */
  fixed?: boolean;
  /** Where the sheet is: the words of the title follow it. */
  what: "need" | "quote";
}) {
  const t = (es: string, en: string) => (lang === "EN" ? en : es);
  const box = useRef<HTMLDivElement>(null);
  const seq = useRef(0);
  const blank = (): Row => ({ key: `n${seq.current++}`, id: "", qty: "1", code: "", desc: "", cost: "", price: 0, locked: false });
  const [rows, setRows] = useState<Row[]>(() => (items.length ? items.map((it) => ({ key: it.id || `s${seq.current++}`, id: it.id, qty: String(it.qty), code: it.code ?? "", desc: it.description, cost: it.unitCost == null ? "" : String(it.unitCost), price: it.unitPrice, locked: !!it.locked })) : [blank()]));
  const [removed, setRemoved] = useState(0);
  // "Mejorar con IA": the row being rewritten, and what the AI answered when it could not.
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [aiMsg, setAiMsg] = useState<string | null>(null);
  // What the rest of the sheet says right now: the supplier's currency and its rate, the Eságara that decides the
  // price (`pct`) or the total typed in «Precio de venta» (`target`), and the costs that pass to the customer at
  // cost, which the customer's document prints on rows of their own (owner, 2026-12-29: the Eságara is earned on the
  // product only).
  const [env, setEnv] = useState<{ cur: string; rate: number; target: number | null; pct: number | null; noSplit: boolean; sup: number; freight: number; tax: number; customs: number; packing: number; wire: number; credit: number; other: number; pass: number }>({ cur: "USD", rate: 1, target: null, pct: null, noSplit: false, sup: 0, freight: 0, tax: 0, customs: 0, packing: 0, wire: 0, credit: 0, other: 0, pass: 0 });
  const nf = (n: number) => new Intl.NumberFormat(lang === "EN" ? "en-US" : "es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);

  const lineCost = (r: Row) => Math.round(numOf(r.qty) * numOf(r.cost) * 100) / 100;
  const total = Math.round(rows.reduce((a, r) => a + lineCost(r) * 100, 0)) / 100;
  const real = rows.filter((r) => r.id || r.desc.trim() || r.code.trim() || numOf(r.cost) > 0);
  const count = real.length;
  const noCost = real.filter((r) => !(numOf(r.cost) > 0)).length;
  const allCosted = count > 0 && noCost === 0;
  // What the products add up to at the prices they have today, and whether one of them is still waiting for its
  // price: what the save rule looks at (pricesKept). The result box below the sheet reads both from here.
  const saleNow = Math.round(real.reduce((a, r) => a + Math.max(1, Math.round(numOf(r.qty)) || 1) * r.price * 100, 0)) / 100;
  const waiting = allCosted && real.some((r) => !(r.price > 0));
  const live = useRef({ sale: 0, waiting: false });
  live.current = { sale: saleNow, waiting };

  // The sheet's "Productos" box is the sum of the rows.
  useEffect(() => {
    const el = box.current?.closest("form")?.elements.namedItem("supplierCost") as HTMLInputElement | null;
    if (!el) return;
    const v = total.toFixed(2);
    if (el.value !== v) el.value = v;
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, [total]);

  // The supplier's currency, the Eságara typed (it gives each product its price) and the costs that pass at cost.
  useEffect(() => {
    const form = box.current?.closest("form");
    if (!form) return;
    const val = (name: string) => numOf((form.elements.namedItem(name) as HTMLInputElement | null)?.value ?? "");
    const read = () => {
      const cur = (form.elements.namedItem("costCurrency") as HTMLSelectElement | null)?.value ?? "USD";
      const rate = cur === "USD" ? 1 : val("fxRate");
      const sup = Math.round(val("supplierCost") * (rate || 1) * 100) / 100;
      const freight = val("freightCost"), tax = val("taxCost"), customs = val("customsCost"), packing = val("packingCost"), wire = val("wireCost"), credit = val("creditAmount");
      const other = Math.round((tax + customs + packing + wire + val("miscCost") - credit) * 100) / 100;
      // What passes to the customer at cost: everything on the sheet that is not the product, less the credit.
      const pass = Math.round((freight + other) * 100) / 100;
      const rawPct = String((form.elements.namedItem("esagaraPct") as HTMLInputElement | null)?.value ?? "").trim().replace(",", ".");
      const p = rawPct === "" ? null : Number(rawPct);
      // With the box still on the Eságara the prices already leave, saving keeps them: the rows keep showing them.
      const stays = p != null && live.current.sale > 0 && pricesKept(Math.round((live.current.sale - pass) * 100) / 100, sup, p, live.current.waiting);
      // A price typed in «Precio de venta» decides instead of the Eságara (the sheet's result box says which: priceBy).
      const typed = typedPrice((form.elements.namedItem("priceBy") as HTMLInputElement | null)?.value, (form.elements.namedItem("salePrice") as HTMLInputElement | null)?.value);
      const target = typed != null && typedPriceMoves(live.current.sale, typed, live.current.waiting) ? typed : null;
      const pct = typed == null && p != null && Number.isFinite(p) && p >= 0 && p <= ESAGARA_MAX_PCT && !stays && sup > 0 ? p : null;
      // The quote's sheet can ask for one all-in price (the box «un solo precio con todo incluido»).
      const noSplit = !!(form.elements.namedItem("noSplit") as HTMLInputElement | null)?.checked;
      const next = { cur, rate: rate || 1, target, pct, noSplit, sup, freight, tax, customs, packing, wire, credit, other, pass };
      setEnv((o) => ((Object.keys(next) as (keyof typeof next)[]).every((k) => o[k] === next[k]) ? o : next));
    };
    read();
    form.addEventListener("input", read);
    form.addEventListener("change", read);
    const iv = window.setInterval(read, 1000);
    return () => { form.removeEventListener("input", read); form.removeEventListener("change", read); window.clearInterval(iv); };
  }, []);

  // "Llenar con IA": the pieces read from the supplier's proforma arrive here. A piece already on the sheet with the
  // same part number takes its price; one lone row without a number is taken as the one lone piece of the document;
  // the rest are added as new rows (never once the products are with the customer).
  useEffect(() => {
    const flat = (s: string) => s.toLowerCase().replace(/[\s\-._/]+/g, "");
    const onPieces = (e: Event) => {
      const d = (e as CustomEvent<PiecesEvent>).detail;
      if (!d || d.form !== box.current?.closest("form")) return;
      setRows((rs) => {
        const next = rs.filter((r) => r.id || r.desc.trim() || r.code.trim() || numOf(r.cost) > 0).map((r) => ({ ...r }));
        const cost = (v: number) => (v > 0 ? String(Math.round(v * 100) / 100) : "");
        for (const p of d.pieces) {
          const hit = (p.code && next.find((r) => r.code.trim() && flat(r.code) === flat(p.code)))
            || (d.pieces.length === 1 && next.length === 1 && !(numOf(next[0].cost) > 0) && (!next[0].code.trim() || !p.code) ? next[0] : null);
          if (hit) { if (p.cost > 0) hit.cost = cost(p.cost); if (!hit.code.trim() && p.code) hit.code = p.code.slice(0, 60); if (!hit.desc.trim()) hit.desc = p.desc.slice(0, 300); continue; }
          if (fixed) continue;
          next.push({ key: `a${seq.current++}`, id: "", qty: String(Math.max(1, Math.round(p.qty) || 1)), code: p.code.slice(0, 60), desc: p.desc.slice(0, 300), cost: cost(p.cost), price: 0, locked: false });
        }
        return next.length ? next : rs;
      });
    };
    window.addEventListener(PIECES_EVENT, onPieces);
    return () => window.removeEventListener(PIECES_EVENT, onPieces);
  }, [fixed]);

  const set = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const add = () => {
    setRows((rs) => [...rs, blank()]);
    // The new row is at the end: put the cursor on its description.
    window.setTimeout(() => { const all = box.current?.querySelectorAll<HTMLInputElement>('input[name="pi_desc"]'); all?.[all.length - 1]?.focus(); }, 0);
  };
  const remove = (r: Row) => {
    if (r.id) setRemoved((n) => n + 1);
    setRows((rs) => { const next = rs.filter((x) => x.key !== r.key); return next.length ? next : [blank()]; });
  };

  const improve = async (r: Row) => {
    if (aiBusy) return;
    setAiMsg(null);
    if (r.desc.trim().length < 3) { setAiMsg(t("Escribe primero la descripción de la pieza: la IA la ordena, no la inventa.", "Type the piece's description first: the AI tidies it, it does not invent it.")); return; }
    setAiBusy(r.key);
    try {
      const out = await improvePieceText(r.code, r.desc);
      if (out.ok) set(r.key, { desc: out.text });
      else setAiMsg(out.reason === "OFF" ? t("La IA no está conectada: la descripción queda como la escribiste.", "The AI is not connected: the description stays as you typed it.")
        : out.reason === "EMPTY" ? t("Escribe primero la descripción de la pieza.", "Type the piece's description first.")
        : t("La IA no respondió. Intenta otra vez; la descripción queda como la escribiste.", "The AI did not answer. Try again; the description stays as you typed it."));
    } catch { setAiMsg(t("La IA no respondió. Intenta otra vez; la descripción queda como la escribiste.", "The AI did not answer. Try again; the description stays as you typed it.")); }
    setAiBusy(null);
  };

  // The prices saving will put, with the same rule the save uses (cost-lines.ts). From the Eságara: each product
  // alone (its unit cost ÷ (1 − Eságara), to the cent) plus its part of the costs that pass at cost. From a total
  // typed in «Precio de venta», or when a product has no cost of its own: that total spread over the products.
  const units = (r: Row) => Math.max(1, Math.round(numOf(r.qty)) || 1);
  const asLines = real.map((r) => ({ qty: units(r), unitPrice: r.price, unitCost: numOf(r.cost) > 0 ? numOf(r.cost) : null }));
  const usdPerUnit = env.cur === "USD" ? null : env.rate;
  const spread = env.target ?? (env.pct != null ? saleForEsagara(env.sup, env.pass, env.pct) : null);
  const nextPrices = !fixed && real.length > 0
    ? (env.pct != null ? pricesForEsagara(asLines, usdPerUnit, env.pass, env.pct) : null) ?? (spread != null ? repriceByCost(asLines, spread) : null)
    : null;
  // Price per unit of a row: the one saving will put when every product has its cost; otherwise the one it has today.
  const anyCalc = nextPrices != null && allCosted;
  const priceOf = (r: Row): { v: number; calc: boolean } => {
    const k = real.indexOf(r);
    return anyCalc && k >= 0 ? { v: nextPrices![k], calc: true } : { v: r.price, calc: false };
  };
  // What the products will add up to after saving: the result box shows it as the sale price.
  const nextSale = nextPrices ? Math.round(nextPrices.reduce((a, p, k) => a + units(real[k]) * Math.round(p * 100), 0)) / 100 : 0;
  // The customer's document shows each piece alone, with the Eságara, and every other cost on a row of its own, at
  // cost (price-split.ts). Same sums as the PDF, so the sheet shows exactly what it prints.
  const shown = real.map((r, k) => ({ qty: units(r), unit: priceOf(r).v, unitCost: asLines[k].unitCost }));
  const snap = !fixed && !env.noSplit ? splitOf({ freightCost: env.freight, taxCost: env.tax, customsCost: env.customs, packingCost: env.packing, wireCost: env.wire, creditAmount: env.credit, otherCosts: env.other }, shown.map((l) => ({ qty: l.qty, unitPrice: l.unit, unitCost: l.unitCost }))) : null;
  const sv = snap && shown.length > 0 && shown.every((l) => l.unit > 0) ? applySplit(shown.map((l) => ({ qty: l.qty, unit: l.unit, total: Math.round(l.qty * l.unit * 100) / 100 })), snap) : null;
  const alone = (r: Row) => { const k = real.indexOf(r); return sv && k >= 0 ? sv.lines[k].unit : null; };
  // For the result box: how the Eságara gave the price (the products alone, and the one piece when there is only
  // one), and the cents the rows at cost are off the sheet (each product's part of them is rounded to the cent).
  const byPct = anyCalc && env.pct != null;
  const goods = byPct ? Math.round(real.reduce((a, r) => a + units(r) * Math.round(aloneForEsagara(numOf(r.cost), usdPerUnit, env.pct!) * 100), 0)) / 100 : 0;
  const how = byPct ? { goods, pass: env.pass, unit: real.length === 1 ? aloneForEsagara(numOf(real[0].cost), usdPerUnit, env.pct!) : null, qty: real.length === 1 ? units(real[0]) : null, cost: real.length === 1 ? Math.round(numOf(real[0].cost) * (usdPerUnit ?? 1) * 10000) / 10000 : null } : null;
  const adj = sv ? Math.round((sv.extras.reduce((a, x) => a + x.amount, 0) - env.pass) * 100) / 100 : 0;
  const title = t("Precio por pieza", "Price per piece");
  const has = count === 0
    ? t("Todavía no hay piezas.", "There are no pieces yet.")
    : what === "quote"
      ? t(`Esta cotización tiene ${count} ${count === 1 ? "pieza" : "piezas"}.`, `This quote has ${count} ${count === 1 ? "piece" : "pieces"}.`)
      : t(`Esta Necesidad tiene ${count} ${count === 1 ? "pieza" : "piezas"}.`, `This Need has ${count} ${count === 1 ? "piece" : "pieces"}.`);

  return (
    <div ref={box} className="liq-prod" id="productos-costo" data-sale={saleNow} data-waiting={waiting ? "1" : "0"} data-next={nextSale} data-how={how ? JSON.stringify(how) : ""} data-split={sv ? JSON.stringify({ products: sv.products, extras: sv.extras, total: sv.total, unit: sv.lines.length === 1 ? sv.lines[0].unit : null, adj }) : ""}>
      <input type="hidden" name="pi_rows" value="1" />
      <div className="liq-prod-h">
        <b><span className="liq-count">{count}</span>{title}</b>
        <span className="src"><b>{has}</b> {t("Una fila por pieza: cantidad, número de pieza, descripción y el precio que cobra el proveedor por unidad. La descripción llega de Localizar o la escribes aquí, y «Mejorar con IA» la ordena. SOLU guarda el precio de cada pieza y calcula su precio de venta: así sale cada una en el PDF de la cotización.", "One row per piece: quantity, part number, description and the price the supplier charges per unit. The description comes from Locate or you type it here, and “Improve with AI” tidies it. SOLU keeps the price of each piece and calculates its sale price: that is how each one comes out on the quote's PDF.")}</span>
      </div>
      <div className="liq-prow head" aria-hidden>
        <span>#</span><span>{t("Cant.", "Qty")}</span><span>{t("Número de pieza", "Part number")}</span><span>{t("Descripción", "Description")}</span>
        <span className="r">{t("Precio proveedor unit.", "Supplier unit price")} {env.cur}</span><span className="r">{t("Total proveedor", "Supplier total")} {env.cur}</span><span className="r">{sv ? t("Precio venta unit. USD · la pieza sola", "Unit sale price USD · the piece alone") : t("Precio venta unit. USD", "Unit sale price USD")}</span><span />
      </div>
      {rows.map((r, n) => {
        const p = priceOf(r);
        const one = alone(r);
        const isReal = !!(r.id || r.desc.trim() || r.code.trim() || numOf(r.cost) > 0);
        return (
          <div className="liq-prow" key={r.key} data-id={r.id} data-real={isReal ? "1" : "0"} data-cost={numOf(r.cost)} data-unit={one ?? p.v} data-allin={p.v}>
            <input type="hidden" name="pi_id" value={r.id} />
            <span className="liq-n">{n + 1}</span>
            <input name="pi_qty" type="number" min="1" step="1" inputMode="numeric" value={r.qty} readOnly={r.locked} onChange={(e) => set(r.key, { qty: e.target.value })} aria-label={t(`Cantidad del producto ${n + 1}`, `Quantity of product ${n + 1}`)} />
            <input name="pi_code" maxLength={60} value={r.code} onChange={(e) => set(r.key, { code: e.target.value })} placeholder={t("Número de pieza", "Part number")} aria-label={t(`Número de pieza ${n + 1}`, `Part number ${n + 1}`)} />
            <span className="liq-desc">
              <input name="pi_desc" maxLength={300} value={r.desc} onChange={(e) => set(r.key, { desc: e.target.value })} placeholder={t("Descripción de la pieza", "Piece description")} aria-label={t(`Descripción de la pieza ${n + 1}`, `Description of piece ${n + 1}`)} />
              <button type="button" className="link small" onClick={() => improve(r)} disabled={aiBusy != null} title={t("La IA ordena la descripción que escribiste. No cambia números de parte ni agrega datos.", "The AI tidies the description you typed. It changes no part number and adds no data.")}>{aiBusy === r.key ? t("Mejorando…", "Improving…") : t("Mejorar con IA", "Improve with AI")}</button>
            </span>
            <input name="pi_cost" className={`r${isReal && count > 1 && !(numOf(r.cost) > 0) ? " miss" : ""}`} type="number" min="0" step="0.01" inputMode="decimal" value={r.cost} onChange={(e) => set(r.key, { cost: e.target.value })} placeholder="0" aria-label={t(`Costo por unidad del producto ${n + 1}`, `Cost per unit of product ${n + 1}`)} />
            <span className="r mono liq-lt" data-l={t("Total proveedor", "Supplier total")}>{lineCost(r) > 0 ? nf(lineCost(r)) : "—"}</span>
            <span className={`r mono liq-lt${p.calc ? " calc" : ""}`} data-l={t("Precio venta unit.", "Unit sale price")}>{one != null ? <>{nf(one)}<small className="liq-all">{t("con todo", "all-in")} {nf(p.v)}</small></> : p.v > 0 ? nf(p.v) : "—"}</span>
            {!fixed && !r.locked ? <button type="button" className="link small" onClick={() => remove(r)} aria-label={t(`Quitar el producto ${n + 1}`, `Remove product ${n + 1}`)}>{t("Quitar", "Remove")}</button> : <span />}
          </div>
        );
      })}
      <div className="liq-prod-f">
        {!fixed
          ? <button type="button" className="btn secondary sm" onClick={add}>{t("+ Agregar pieza", "+ Add a piece")}</button>
          : <span className="src">{t("El precio ya está con el cliente: aquí no se agregan ni se quitan productos. Para cambiarlos, crea una revisión de la cotización.", "The price is already with the customer: products are not added or removed here. To change them, create a revision of the quote.")}</span>}
        <span className="grow" />
        <span className="liq-sum">{t("Piezas", "Pieces")}: <b className="mono">{env.cur} {nf(total)}</b></span>
      </div>
      {aiMsg && <span className="attn-t small" role="status">{aiMsg}</span>}
      {seeded && <span className="attn-t small" role="status">{t("Antes solo había un total para todos los productos: SOLU lo repartió entre ellos. Revisa el costo de cada uno y corrígelo.", "There used to be only one total for all the products: SOLU spread it over them. Check the cost of each one and correct it.")}</span>}
      {removed > 0 && <span className="attn-t small" role="status">{t(`${removed === 1 ? "Quitaste 1 producto: se quita" : `Quitaste ${removed} productos: se quitan`} al guardar.`, `You removed ${removed} ${removed === 1 ? "product: it is" : "products: they are"} removed on save.`)}</span>}
      {!fixed && count > 1 && noCost > 0 && <span className="attn-t small" role="status">{t(`Falta el costo de ${noCost} ${noCost === 1 ? "producto" : "productos"}: escríbelo para que cada uno tenga su precio según lo que cuesta.`, `The cost of ${noCost} ${noCost === 1 ? "product is" : "products is"} missing: type it so each one gets its price from what it costs.`)}</span>}
      {sv && <span className="src" id="precio-pieza-sola">{t("«Precio venta unit.» es lo que vale cada pieza sola: su costo por unidad con tu Eságara. Así sale en el PDF del cliente, y por la cantidad da el total del producto. Debajo, «con todo» le suma su parte de los demás costos, que pasan al costo, sin Eságara.", "“Unit sale price” is what each piece is worth alone: its cost per unit with your Eságara. That is how it comes out on the customer's PDF, and times the quantity it gives the product's total. Below it, “all-in” adds its part of the other costs, which pass at cost, with no Eságara.")}</span>}
      {anyCalc && count > 1 && <span className="src">{t("Cada producto gana la misma Eságara sobre su costo. El envío, los impuestos y los demás costos pasan al costo, sin Eságara, repartidos según lo que cuesta cada producto.", "Each product earns the same Eságara over its cost. Shipping, taxes and the other costs pass at cost, with no Eságara, spread by what each product costs.")}</span>}
    </div>
  );
}
