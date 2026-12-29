"use client";

import { useEffect, useRef, useState } from "react";
import { ESAGARA_MAX_PCT, pricesKept, saleForEsagara, typedPrice, typedPriceMoves } from "@/lib/cost-lines";
import { splitLabel, type SplitKey } from "@/lib/price-split";
import { EXPORT_DECLARATION_OVER, EXPORT_DECLARATION_USD, exportDeclarationMissing, scaleEsagara, usualCosts } from "@/lib/liquidador";

// Live result of the cost settlement sheet: adds what is typed (before saving) and shows the total cost, the
// Eságara the person wants (a % they type and adjust) and the sale price that comes out of both. The Eságara is
// earned on the product only (owner, 2026-12-29): price = product ÷ (1 − Eságara %) + every other cost, at cost.
// With the Eságara box empty, the price is the one the products already
// have and the Eságara is whatever that leaves. «Precio de venta» is a box too (owner, 2026-12-11): a price typed
// there is taken as typed and the Eságara follows it. The box typed in last decides (hidden `priceBy`). When a typed cost is lower than the saved one, the "why" box
// appears right there (the server asks for it anyway). Display only: the server recalculates on save.

const OTHER = ["taxCost", "customsCost", "packingCost", "wireCost", "miscCost"];
// The rows the Excel liquidador opened with an amount in (lib/liquidador.ts).
const USUAL_ROWS = ["freightCost", "customsCost", "packingCost", "wireCost"] as const;
// The rows the customer's document prints on a line of their own, at cost (lib/price-split).
const SPLIT_ROWS = ["freightCost", "taxCost", "customsCost", "packingCost", "wireCost", "miscCost"] as const;

type Live = { cost: number; noRate: boolean; drop: boolean; pct: number | null; pctBad: boolean; rows: number | null; costed: boolean; /** shipping, taxes, customs or packing has an amount */ named: boolean; /** products in USD, and what is typed in Aduana */ sup: number; customs: number; /** rows of the usual amounts still at 0 */ empty: number; /** what the product rows add up to at today's prices (0 = unknown), and whether one waits for its price */ rowsSale: number; waiting: boolean; /** the price typed in «Precio de venta» while that box decides (null = the Eságara decides) */ typed: number | null; /** what the product rows will add up to after saving, with unit prices to the cent (0 = not known) */ next: number; /** how the customer's document will show the price, as the product rows worked it out ("" = one all-in price) */ split: string; /** how the Eságara gave the price, as the product rows worked it out ("" = it did not) */ how: string };

type SplitShown = { products: number; extras: { k: SplitKey; amount: number }[]; total: number; unit: number | null; /** cents the rows at cost are off the sheet */ adj?: number };
/** The products alone at the Eságara typed, what passes at cost, and the one piece when the sheet has only one. */
type HowShown = { goods: number; pass: number; unit: number | null; qty: number | null; cost: number | null };

export function CostTotal({ lang, sale, pct, lines, threshold, fixed, saved, note, askAlways, noPriceOk, savedNoPrice, splitChoice, priceTool }: {
  /** The sheet has «Investigar el precio de mercado» in its tools panel: the box offers it beside the price. */
  priceTool?: boolean;
  /** The quote's sheet: whether its document shows the price split (the box to ask for one all-in price is drawn).
   *  Absent on the Need's sheet, which only previews the split. */
  splitChoice?: boolean;
  /** The price is already committed with the customer: the Eságara is shown as a result, not asked. */
  fixed?: boolean;
  lang: "ES" | "EN";
  /** What the products add up to today. */
  sale: number;
  /** Eságara % those prices leave over the saved costs (null = no price or no cost yet). */
  pct: number | null;
  /** How many products will take the price. */
  lines: number;
  /** Commercial policy: below this % the quote needs an approved exception. */
  threshold?: number | null;
  saved: { supplier: number; freight: number; other: number };
  note: string | null;
  askAlways: boolean;
  /** The Need's sheet: the costs can be saved before there is a sale price. */
  noPriceOk?: boolean;
  /** The costs of this sheet were already saved without a price. */
  savedNoPrice?: boolean;
}) {
  const t = (es: string, en: string) => (lang === "EN" ? en : es);
  const box = useRef<HTMLDivElement>(null);
  const [v, setV] = useState<Live | null>(null);
  const nf = (n: number) => new Intl.NumberFormat(lang === "EN" ? "en-US" : "es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
  // The Eságara as it was typed: it can carry more than two decimals (to land on an exact price).
  const pf = (n: number) => new Intl.NumberFormat(lang === "EN" ? "en-US" : "es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 6 }).format(n);
  const { supplier, freight, other } = saved;
  // The scale fills the Eságara by itself until someone types (see below); `auto` is what it last put.
  const auto = useRef<string | null>(null);
  const [noPrice, setNoPrice] = useState(!!noPriceOk && !!savedNoPrice && pct == null);
  const [, setTick] = useState(0);
  // Which box decides, for the server ("price" = the price box). Kept in state as well as in the hidden field:
  // React draws the field again on every change, and would put back whatever it believes the value is.
  const [by, setBy] = useState<"" | "price">("");
  // «Un solo precio con todo incluido»: the person's choice for the customer's document (quote's sheet only).
  const [oneLine, setOneLine] = useState(splitChoice === false);

  useEffect(() => {
    const form = box.current?.closest("form");
    if (!form) return;
    const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | null;
    // Which of the two boxes decides: the one the person typed in last. It runs before every other reader of the
    // form (capture phase), so the product rows see it on the same keystroke. Emptying the price box means "no
    // price": the Eságara is emptied with it, so the price does not come back from it.
    const drive = (e: Event) => {
      const src = e.target as HTMLInputElement | null;
      const hid = field("priceBy");
      if (!hid || !src) return;
      const decide = (who: "" | "price") => { hid.value = who; setBy(who); };
      if (src.name === "esagaraPct") decide("");
      if (src.name !== "salePrice") return;
      const has = src.value.trim() !== "";
      decide(has ? "price" : "");
      auto.current = auto.current ?? "";
      if (has) return;
      const g = field("esagaraPct");
      if (g) g.value = "";
      if (noPriceOk) setNoPrice(true);
    };
    const val = (name: string) => {
      const el = form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null;
      const n = el ? Number(String(el.value).replace(",", ".")) : 0;
      return Number.isFinite(n) && n > 0 ? n : 0;
    };
    const c = (n: number) => Math.round(n * 100);
    const read = () => {
      const cur = (form.elements.namedItem("costCurrency") as HTMLSelectElement | null)?.value ?? "USD";
      const rate = cur === "USD" ? 1 : val("fxRate");
      const sup = c(val("supplierCost") * (rate || 1));
      const fre = c(val("freightCost"));
      const oth = OTHER.reduce((a, k) => a + c(val(k)), 0);
      const lower = (now: number, before: number) => before > 0 && now < c(before);
      const rawPct = String((form.elements.namedItem("esagaraPct") as HTMLInputElement | null)?.value ?? "").trim().replace(",", ".");
      // While the price box decides, the Eságara box only shows what that price leaves: it is not read.
      const typed = typedPrice(field("priceBy")?.value, field("salePrice")?.value);
      const p = typed != null || rawPct === "" ? null : Number(rawPct);
      const pctBad = p != null && !(Number.isFinite(p) && p >= 0 && p <= ESAGARA_MAX_PCT);
      // With one row per product on the sheet (ProductRows), the count and "each has its cost" are read live.
      const costs = [...form.querySelectorAll<HTMLInputElement>('.liq-prod input[name="pi_cost"]')];
      const descs = [...form.querySelectorAll<HTMLInputElement>('.liq-prod input[name="pi_desc"]')];
      const ids = [...form.querySelectorAll<HTMLInputElement>('.liq-prod input[name="pi_id"]')];
      const real = costs.map((el, n) => ({ c: Number(String(el.value).replace(",", ".")) || 0, on: !!(ids[n]?.value || descs[n]?.value.trim() || Number(el.value) > 0) })).filter((r) => r.on);
      const rows = form.querySelector(".liq-prod") ? real.length : null;
      const costed = real.length > 0 && real.every((r) => r.c > 0);
      const empty = USUAL_ROWS.filter((k) => !(val(k) > 0)).length;
      const prod = form.querySelector<HTMLElement>(".liq-prod");
      const rowsSale = Number(prod?.dataset.sale ?? 0) || 0;
      const waiting = prod?.dataset.waiting === "1";
      const after = Number(prod?.dataset.next ?? 0) || 0;
      const next: Live = { cost: (sup + fre + oth - c(val("creditAmount"))) / 100, noRate: cur !== "USD" && !rate, drop: lower(sup, supplier) || lower(fre, freight) || lower(oth, other), pct: pctBad ? null : p, pctBad, rows, costed, named: SPLIT_ROWS.some((k) => val(k) > 0), sup: sup / 100, customs: val("customsCost"), empty, rowsSale, waiting, typed, next: after, split: prod?.dataset.split ?? "", how: prod?.dataset.how ?? "" };
      setV((o) => (o && o.cost === next.cost && o.noRate === next.noRate && o.drop === next.drop && o.pct === next.pct && o.pctBad === next.pctBad && o.rows === next.rows && o.costed === next.costed && o.named === next.named && o.sup === next.sup && o.customs === next.customs && o.empty === next.empty && o.rowsSale === next.rowsSale && o.waiting === next.waiting && o.typed === next.typed && o.next === next.next && o.split === next.split && o.how === next.how ? o : next));
    };
    read();
    form.addEventListener("input", drive, true);
    form.addEventListener("input", read);
    form.addEventListener("change", read);
    // After a save the browser puts every box back to what the page says: read again once it has.
    const onReset = () => { const hid = field("priceBy"); if (hid) hid.value = ""; setBy(""); window.setTimeout(read, 0); };
    form.addEventListener("reset", onReset);
    // The product rows publish their totals as attributes after they draw: read again when they change.
    const prodBox = form.querySelector(".liq-prod");
    const mo = prodBox ? new MutationObserver(read) : null;
    if (prodBox) mo!.observe(prodBox, { attributes: true, attributeFilter: ["data-sale", "data-waiting", "data-next", "data-split", "data-how"] });
    // The rate can be filled by the market lookup without a typing event.
    const iv = window.setInterval(read, 1000);
    return () => { form.removeEventListener("input", drive, true); form.removeEventListener("input", read); form.removeEventListener("change", read); form.removeEventListener("reset", onReset); mo?.disconnect(); window.clearInterval(iv); };
  }, [supplier, freight, other, noPriceOk]);

  // The Eságara typed decides the price; with none typed, the price is what the products have today.
  const n = v?.rows ?? lines;
  const how = v?.costed ? t(", cada uno según su costo", ", each one by its cost") : null;
  // The same rule as saving (pricesKept): with the box still on the Eságara that today's prices leave, saving keeps
  // those prices, so that is the price shown (12.46 in the box for a price that leaves 12.4568 % must not announce
  // another price).
  // A price typed in «Precio de venta» is the price, as typed (same rule as saving: typedPrice / typedPriceMoves).
  const typed = !fixed && v ? v.typed : null;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  // What passes to the customer at cost: every cost of the sheet that is not the product (the credit already off).
  const pass = v ? r2(v.cost - v.sup) : 0;
  const calc = v && typed == null ? saleForEsagara(v.sup, pass, v.pct) : null;
  const today = v && v.rowsSale > 0 ? v.rowsSale : sale;
  const kept = !fixed && typed == null && v != null && calc != null && today > 0 && pricesKept(r2(today - pass), v.sup, v.pct!, v.waiting);
  // The product rows work the price out to the cent (each product alone, plus its part of what passes at cost):
  // that is the price saving will put, so it is the one shown.
  const fromPct = kept || calc == null ? null : v != null && v.next > 0 ? v.next : calc;
  const typedMoves = typed != null && v != null && typedPriceMoves(today, typed, v.waiting);
  const price = typed ?? (kept ? today : fromPct ?? sale);
  // The total that saving will put on the products (null = the prices stay as they are).
  const target = typed != null ? (typedMoves ? typed : null) : fromPct;
  // The Eságara is measured on the product: what the sale leaves ÷ the sale without what passes at cost.
  const onProduct = (s: number) => (v && v.sup > 0 && s - pass > 0 ? ((s - v.cost) / (s - pass)) * 100 : null);
  const leaves = kept ? onProduct(today) : null;
  const p4 = (n: number) => new Intl.NumberFormat(lang === "EN" ? "en-US" : "es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(n);
  const es = v ? r2(price - v.cost) : 0;
  const esPct = price > 0 ? onProduct(price) : null;
  // The same Eságara over the whole sale: how the 20 % reference, the commissions and the reports read it today.
  const onSale = v && v.cost > 0 && price > 0 ? (es / price) * 100 : null;
  const moves = target != null && Math.abs(target - sale) > 0.005;
  const loss = !fixed && v != null && v.cost > 0 && price > 0 && price < v.cost;
  const low = !loss && threshold != null && onSale != null && Math.round(onSale * 100) / 100 < threshold;
  // Unit prices go to the cent, so several units may not add up to the exact total asked for.
  const cents = v != null && target != null && v.next > 0 && Math.abs(v.next - target) > 0.005 ? v.next : null;
  // How the Eságara gave the price, as the product rows worked it out.
  const howIt: HowShown | null = (() => { try { return v?.how ? (JSON.parse(v.how) as HowShown) : null; } catch { return null; } })();
  // What saving does to the products when the price moves to `to`.
  const onSave = (to: number) => (n === 0
    ? t("Todavía no hay productos: agrega uno para que tome este precio.", "There are no products yet: add one so it takes this price.")
    : sale > 0
      ? t(`Hoy los productos suman USD ${nf(sale)}: al guardar ${n === 1 ? "el producto pasa" : `los ${n} productos pasan`} a USD ${nf(to)}${n > 1 ? how ?? ", en la misma proporción de sus precios" : ""}.`, `Today the products add up to USD ${nf(sale)}: on save the ${n === 1 ? "product becomes" : `${n} products become`} USD ${nf(to)}${n > 1 ? how ?? ", in the same proportion as their prices" : ""}.`)
      : t(`Al guardar, SOLU pone este precio en ${n === 1 ? "el producto" : `los ${n} productos${how ?? ", repartido por unidades"}`}.`, `On save, SOLU puts this price on ${n === 1 ? "the product" : `the ${n} products${how ?? ", split by units"}`}.`));
  // In words: how the Eságara gave this price. With one product, its unit price and the multiplication are shown.
  const passText = (x: number) => (Math.abs(x) < 0.005 ? "" : x > 0
    ? t(`, más ${nf(x)} de los demás costos, que pasan al costo`, `, plus ${nf(x)} of the other costs, which pass at cost`)
    : t(`, menos ${nf(-x)} del crédito a favor`, `, less ${nf(-x)} of the credit in our favor`));
  const howText = (to: number) => {
    const g = howIt && v ? howIt : null;
    const pc = pf(v?.pct ?? 0);
    if (g && g.unit != null && g.qty != null && g.cost != null) {
      const off = r2(to - g.goods - g.pass);
      return t(`Producto: ${p4(g.cost)} ÷ (1 − ${pc} %) = ${nf(g.unit)} por unidad${g.qty > 1 ? ` × ${g.qty} = ${nf(g.goods)}` : ""}${passText(g.pass)}${Math.abs(off) > 0.004 ? ` (y ${nf(off)} de ajuste de centavos)` : ""} = ${nf(to)}.`, `Product: ${p4(g.cost)} ÷ (1 − ${pc} %) = ${nf(g.unit)} per unit${g.qty > 1 ? ` × ${g.qty} = ${nf(g.goods)}` : ""}${passText(g.pass)}${Math.abs(off) > 0.004 ? ` (and ${nf(off)} of cent adjustment)` : ""} = ${nf(to)}.`);
    }
    if (g) {
      const off = r2(to - g.goods - g.pass);
      return t(`Cada producto: su costo por unidad ÷ (1 − ${pc} %). Los productos suman ${nf(g.goods)}${passText(g.pass)}${Math.abs(off) > 0.004 ? ` (y ${nf(off)} de ajuste de centavos)` : ""} = ${nf(to)}.`, `Each product: its cost per unit ÷ (1 − ${pc} %). The products add up to ${nf(g.goods)}${passText(g.pass)}${Math.abs(off) > 0.004 ? ` (and ${nf(off)} of cent adjustment)` : ""} = ${nf(to)}.`);
    }
    return t(`Producto ${nf(v?.sup ?? 0)} ÷ (1 − ${pc} %) = ${nf(r2(to - pass))}${passText(pass)} = ${nf(to)}.`, `Product ${nf(v?.sup ?? 0)} ÷ (1 − ${pc} %) = ${nf(r2(to - pass))}${passText(pass)} = ${nf(to)}.`);
  };
  const ask = askAlways || !!note || !!v?.drop;
  // How the customer's document shows the price, exactly as the PDF will print it (worked out by the product rows).
  const shownSplit: SplitShown | null = (() => { try { return v?.split ? (JSON.parse(v.split) as SplitShown) : null; } catch { return null; } })();
  const L = lang === "EN" ? "EN" : "ES";
  // From the Excel liquidador: its usual amounts, its margin scale (a suggestion) and its export-declaration note.
  const [usualMsg, setUsualMsg] = useState<string | null>(null);
  // The scale is a margin in money over the total cost; as an Eságara it is stated over the product, like the box.
  const scale0 = v && v.cost > 0 && v.sup > 0 ? scaleEsagara(v.cost) : null;
  const scale = scale0 && v ? { ...scale0, pct: Math.round((scale0.margin / (v.sup + scale0.margin)) * 10000) / 100 } : null;
  const put = (name: string, value: string, onlyEmpty = true) => {
    const el = box.current?.closest("form")?.elements.namedItem(name) as HTMLInputElement | null;
    if (!el || (onlyEmpty && (el.type === "number" ? Number(el.value) > 0 : el.value.trim() !== ""))) return false;
    el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  };
  // Owner, 2026-11-30: the scale fills the Eságara by itself on a sheet that has no price yet, and the box stays
  // the person's to change. It follows the cost while nobody has typed over it; once typed (or cleared), it is left alone.
  // 2026-12-11: on the Need's sheet the price may not be known yet. «Aún no hay precio: dejarla vacía» empties the box,
  // and costs that were saved without a price stay without one: there the scale is only offered («Usar esta
  // Eságara»), so opening the sheet again and saving it does not put a price nobody decided.
  const scalePct = scale?.pct ?? null;
  useEffect(() => {
    if (fixed || pct != null || scalePct == null || noPrice) return;
    const form = box.current?.closest("form");
    const el = form?.elements.namedItem("esagaraPct") as HTMLInputElement | null;
    // Never while the price box decides: there the Eságara box only shows what the typed price leaves.
    if (!el || (form?.elements.namedItem("priceBy") as HTMLInputElement | null)?.value === "price") return;
    const next = scalePct.toFixed(2);
    const mine = el.value.trim() === "" ? auto.current === null : el.value === auto.current;
    if (!mine || el.value === next) return;
    el.value = next;
    auto.current = next;
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, [scalePct, fixed, pct, noPrice]);
  const leaveEmpty = () => { setNoPrice(true); put("esagaraPct", "", false); };
  // The two boxes follow each other: the one that does not decide shows what comes out of the other. A box is never
  // rewritten while the cursor is in it (it catches up when the cursor leaves: onBlur).
  useEffect(() => {
    if (fixed || !v) return;
    const form = box.current?.closest("form");
    const write = (name: string, s: string) => {
      const el = form?.elements.namedItem(name) as HTMLInputElement | null;
      if (el && el !== document.activeElement && el.value !== s) el.value = s;
    };
    if (v.typed != null) write("esagaraPct", v.cost > 0 && esPct != null ? esPct.toFixed(2) : "");
    else write("salePrice", price > 0 ? price.toFixed(2) : "");
  });
  const again = () => setTick((x) => x + 1);
  const fillUsual = () => {
    const u = usualCosts(v?.sup ?? 0);
    const names: Record<(typeof USUAL_ROWS)[number], string> = { freightCost: t("Envío", "Shipping"), customsCost: t("Aduana", "Customs"), packingCost: t("Empaque", "Packing"), wireCost: t("Giro", "Bank wire") };
    const done = USUAL_ROWS.filter((k) => put(k, u[k].toFixed(2))).map((k) => `${names[k]} ${nf(u[k])}`);
    // On the quote the sheet asks where each amount comes from.
    if (done.length) { put("freightSrc", t("Valor habitual del liquidador: confirmar con el transportador", "Usual amount of the liquidador: confirm with the carrier")); put("otherSrc", t("Valores habituales del liquidador", "Usual amounts of the liquidador")); }
    setUsualMsg(done.length
      ? t(`Se pusieron: ${done.join(" · ")}. Lo que ya tenía un valor no se tocó. Cambia lo que no corresponda a este caso.`, `Filled in: ${done.join(" · ")}. What already had an amount was not touched. Change whatever does not fit this case.`)
      : t("Esas filas ya tienen un valor: no se cambió nada.", "Those rows already have an amount: nothing was changed."));
  };
  return (
    <div ref={box} className="liq-end">
      {!fixed && <input type="hidden" name="priceBy" value={by} />}
      {!fixed && v && (v.empty > 0 || usualMsg) && (
        <div className="liq-usual">
          <button type="button" className="btn secondary sm" onClick={fillUsual}>{t("Poner los valores habituales", "Fill in the usual amounts")}</button>
          <span className="src">{usualMsg ?? t(`Los del liquidador de Excel, solo en las filas que estén en 0: Envío 200 · Aduana 10 de manejo DHL${(v.sup ?? 0) > EXPORT_DECLARATION_OVER ? ` + ${EXPORT_DECLARATION_USD} de declaración de exportación` : ""} · Empaque 20 · Giro 60 (45 al proveedor + 15 por recibir el pago).`, `Those of the Excel liquidador, only on rows that are at 0: Shipping 200 · Customs 10 DHL handling${(v.sup ?? 0) > EXPORT_DECLARATION_OVER ? ` + ${EXPORT_DECLARATION_USD} export declaration` : ""} · Packing 20 · Bank wire 60 (45 to the supplier + 15 to receive the payment).`)}</span>
        </div>
      )}
      {!fixed && v && exportDeclarationMissing(v.sup, v.customs) && (
        <p className="note attn" role="status" style={{ margin: 0 }}>{t(`Mercancía mayor a U$${EXPORT_DECLARATION_OVER}: normalmente se cobra la declaración de exportación (U$${EXPORT_DECLARATION_USD}), que va en «Aduana». Es un aviso: puedes guardar así.`, `Goods over U$${EXPORT_DECLARATION_OVER}: the export declaration (U$${EXPORT_DECLARATION_USD}) is normally charged, and it goes under “Customs”. This is a notice: you can save as it is.`)}</p>
      )}
      <div className="liq-total" role="status">
        <div><span>{t("Costo total", "Total cost")}</span><b className="mono">USD {nf(v?.cost ?? 0)}</b></div>
        {!fixed && (
          <div className="liq-es">
            <label htmlFor="liq-esagaraPct">{t("Eságara que quieres ganar", "Eságara you want to earn")}<small>{t("Es tuya: escríbela y ajústala. Se aplica solo al precio por unidad del producto; los demás costos pasan al costo.", "It is yours: type it and adjust it. It applies only to the product's price per unit; the other costs pass at cost.")}</small></label>
            <span className="liq-pct">
              <input id="liq-esagaraPct" name="esagaraPct" type="number" min={typed != null ? undefined : "0"} max={typed != null ? undefined : ESAGARA_MAX_PCT} step="any" inputMode="decimal" defaultValue={pct != null && pct >= 0 && pct <= ESAGARA_MAX_PCT ? pct.toFixed(2) : ""} placeholder={threshold != null ? String(threshold) : "30"} aria-describedby="liq-es-how" onBlur={again} />
              <span aria-hidden>%</span>
            </span>
          </div>
        )}
        {!fixed && scale && (
          <div className="liq-scale">
            <span className="src">{t(`Escala del liquidador para este costo: ${scale.rule} = USD ${nf(scale.margin)}, que sobre el producto es una Eságara de ${nf(scale.pct)} %.${pct != null || typed != null || (noPrice && v?.pct != null) ? "" : noPrice ? " Mientras la Eságara esté vacía, se guardan los costos sin precio de venta." : " SOLU la pone sola mientras no escribas otra: cámbiala cuando quieras."}`, `Liquidador scale for this cost: ${scale.rule} = USD ${nf(scale.margin)}, which over the product is an Eságara of ${nf(scale.pct)} %.${pct != null || typed != null || (noPrice && v?.pct != null) ? "" : noPrice ? " While the Eságara is empty, the costs are saved with no sale price." : " SOLU fills it in by itself until you type another: change it whenever you want."}`)}</span>
            {v?.pct !== scale.pct
              ? <button type="button" className="link small" onClick={() => put("esagaraPct", scale.pct.toFixed(2), false)}>{t("Usar esta Eságara", "Use this Eságara")}</button>
              : noPriceOk && pct == null && <button type="button" className="link small" onClick={leaveEmpty}>{t("Aún no hay precio: dejarla vacía", "No price yet: leave it empty")}</button>}
          </div>
        )}
        {v && v.pctBad && <span className="risk-t">{t(`La Eságara va entre 0 y ${ESAGARA_MAX_PCT} %.`, `Eságara goes from 0 to ${ESAGARA_MAX_PCT} %.`)}</span>}
        {v && price > 0 && v.cost > 0 && <div className={es < 0 ? "neg" : undefined}><span>{t("Eságara en dinero", "Eságara in money")}</span><b className="mono">USD {nf(es)}{v.pct == null && esPct != null ? ` · ${nf(esPct)} %` : ""}</b></div>}
        {!fixed
          ? (
            <div className="big liq-es">
              <label htmlFor="liq-salePrice">{t("Precio de venta", "Sale price")}<small>{t("Si ya lo sabes, escríbelo: la Eságara se calcula sola.", "If you already know it, type it: the Eságara works itself out.")}</small></label>
              <span className="liq-pct liq-price">
                <span aria-hidden>USD</span>
                <input id="liq-salePrice" name="salePrice" type="number" min="0" step="any" inputMode="decimal" defaultValue={sale > 0 ? sale.toFixed(2) : ""} placeholder="0.00" aria-describedby="liq-es-how" onBlur={again} />
              </span>
            </div>
          )
          : v && (
            <div className="big">
              <span>{t("Precio de venta", "Sale price")}</span>
              <b className="mono">{price > 0 ? `USD ${nf(price)}` : "—"}</b>
            </div>
          )}
        {v && (
          <>
            <span className="src" id="liq-es-how">
              {typed != null
                ? <>{v.cost > 0 && esPct != null
                      ? t(`Precio escrito por ti: quitando ${nf(pass)} de los demás costos, que pasan al costo, el producto queda en ${nf(r2(price - pass))} y deja una Eságara de ${p4(esPct)} % sobre su costo de ${nf(v.sup)}.`, `Price typed by you: taking off ${nf(pass)} of the other costs, which pass at cost, the product is left at ${nf(r2(price - pass))} and leaves an Eságara of ${p4(esPct)} % over its cost of ${nf(v.sup)}.`)
                      : v.cost > 0
                        ? t("Precio escrito por ti. Falta el costo del producto: la Eságara se mide sobre él y se verá cuando lo escribas.", "Price typed by you. The product's cost is missing: the Eságara is measured on it and will show once you type it.")
                        : t("Precio escrito por ti. Todavía no hay costos: la Eságara se verá cuando los escribas.", "Price typed by you. There are no costs yet: the Eságara will show once you type them.")}{" "}
                    {moves ? onSave(typed) : !typedMoves ? t("Es el precio que ya tienen los productos: al guardar no cambia.", "It is the price the products already have: it does not change on save.") : null}
                  </>
                : kept && leaves != null
                ? t(`Los productos ya tienen este precio, que deja una Eságara de ${nf(leaves)} % sobre el producto: al guardar no cambia. Para otro precio, escríbelo en «Precio de venta» o cambia la Eságara.`, `The products already have this price, which leaves an Eságara of ${nf(leaves)} % over the product: it does not change on save. For another price, type it under “Sale price” or change the Eságara.`)
                : fromPct != null
                ? <>{howText(fromPct)}{" "}
                    {moves && onSave(fromPct)}
                  </>
                : v.pct != null && !(v.sup > 0)
                  ? t("Escribe primero el costo del producto: la Eságara se aplica sobre él, y de ahí sale el precio.", "Type the product's cost first: the Eságara applies to it, and the price comes from there.")
                  : fixed
                    ? t("El precio ya se le presentó al cliente: aquí no cambia. Para cambiarlo, crea una revisión de la cotización.", "The price was already presented to the customer: it does not change here. To change it, create a revision of the quote.")
                  : price > 0
                    ? t("Este precio es el que tienen hoy los productos. Escribe otro precio, o la Eságara que quieres y SOLU lo calcula.", "This is the price the products have today. Type another price, or the Eságara you want and SOLU calculates it.")
                    : t("Escribe la Eságara o el precio de venta: el otro se calcula solo. Precio = producto ÷ (1 − Eságara) + los demás costos, al costo.", "Type the Eságara or the sale price: the other one works itself out. Price = product ÷ (1 − Eságara) + the other costs, at cost.")}
            </span>
            {loss && <span className="risk-t" role="status">{t(`Ojo: este precio está por debajo del costo total; se perderían USD ${nf(-es)}. Si es lo que quieres, puedes guardarlo: es tu decisión.`, `Careful: this price is below the total cost; USD ${nf(-es)} would be lost. If that is what you want, you can save it: it is your decision.`)}</span>}
            {cents != null && <span className="src">{t(`El precio por unidad va al centavo: los productos quedan sumando USD ${nf(cents)}.`, `Unit prices go to the cent: the products end up adding to USD ${nf(cents)}.`)}</span>}
            {onSale != null && esPct != null && Math.abs(onSale - esPct) > 0.005
              ? <span className="src" id="liq-es-venta">{t(`Sobre el total de la venta, esta Eságara es ${nf(onSale)} %: así la leen hoy la referencia${threshold != null ? ` de ${threshold} %` : ""}, las comisiones y los informes.${low ? " Queda por debajo de la referencia; se puede presentar así: es tu decisión." : ""}`, `Over the whole sale, this Eságara is ${nf(onSale)} %: that is how the${threshold != null ? ` ${threshold} %` : ""} reference, the commissions and the reports read it today.${low ? " It is below the reference; it can be presented like this: it is your decision." : ""}`)}</span>
              : low && <span className="src">{t(`Por debajo de la referencia de ${threshold} %. Se puede presentar así: es tu decisión.`, `Below the ${threshold} % reference. It can be presented like this: it is your decision.`)}</span>}
            {v.noRate && <span className="risk-t">{t("Falta la tasa de la moneda del proveedor.", "The supplier currency rate is missing.")}</span>}
          </>
        )}
        {priceTool && <span className="src liq-mkt">{t("¿No sabes si este precio está bien para el mercado?", "Not sure this price is right for the market?")} <button type="button" className="linkish" data-sheet-tool="price">{t("Investigar el precio de mercado", "Research the market price")}</button></span>}
      </div>
      {!fixed && v && (
        <div className="liq-pdf" id="desglose-pdf">
          <b>{splitChoice === undefined ? t("Así lo verá el cliente en la cotización", "How the customer will see it on the quote") : t("Así lo ve el cliente en el PDF", "How the customer sees it on the PDF")}</b>
          {shownSplit ? (
            <>
              <ul>
                <li><span>{n === 1 ? t("Producto", "Product") : t(`Productos (${n})`, `Products (${n})`)}{shownSplit.unit != null && <small>{t(`USD ${nf(shownSplit.unit)} por unidad`, `USD ${nf(shownSplit.unit)} per unit`)}</small>}</span><b className="mono">USD {nf(shownSplit.products)}</b></li>
                {shownSplit.extras.map((x) => <li key={x.k}><span>{splitLabel(x.k, L)}</span><b className="mono">USD {nf(x.amount)}</b></li>)}
                <li className="tot"><span>Total</span><b className="mono">USD {nf(shownSplit.total)}</b></li>
              </ul>
              <span className="src">{t("La Eságara va solo en el precio por unidad del producto. Lo demás pasa al costo, sin Eságara, cada cosa en su renglón: el giro sale como «Gastos bancarios» y «Otros» como «Otros cargos». El crédito a favor no tiene renglón: se resta del renglón más grande.", "The Eságara goes only in the product's price per unit. Everything else passes at cost, with no Eságara, each on its own row: the bank wire prints as “Bank charges” and “Other” as “Other charges”. The credit in our favor has no row: it is taken off the biggest row.")}{shownSplit.adj != null && Math.abs(shownSplit.adj) > 0.004 && ` ${t(`El renglón más grande lleva ${nf(Math.abs(shownSplit.adj))} ${shownSplit.adj > 0 ? "de más" : "de menos"}: son los centavos que hacen falta para que el precio por unidad quede exacto.`, `The biggest row carries ${nf(Math.abs(shownSplit.adj))} ${shownSplit.adj > 0 ? "more" : "less"}: the cents needed for the price per unit to come out exact.`)}`}</span>
            </>
          ) : (
            <span className="src">{oneLine
              ? t("Un solo precio por producto, con todo incluido. El PDF dice «El precio incluye» con los nombres de lo que cubre, sin valores.", "One price per product, everything included. The PDF says “Price includes” with the names of what it covers, without amounts.")
              : price > 0 && v.named
                ? v.costed
                  ? t("Con estos valores no hay cómo separar el producto de lo demás (pasa, por ejemplo, cuando el crédito a favor cubre los demás costos): el PDF muestra un solo precio por producto, con todo incluido.", "With these amounts the product cannot be told apart from the rest (it happens, for example, when the credit in our favor covers the other costs): the PDF shows one all-in price per product.")
                  : t("El desglose aparece cuando cada pieza tenga su costo: escríbelo arriba, en «Precio proveedor unit.». Mientras tanto, el PDF muestra un solo precio por producto, con todo incluido.", "The split shows once every piece has its cost: type it above, in “Supplier unit price”. Until then, the PDF shows one all-in price per product.")
              : price > 0
                ? t("En la hoja no hay otros costos con valor (envío, impuestos, aduana, empaque, giro, otros): el PDF muestra un solo precio por producto. Cuando escribas alguno, sale en su propio renglón, al costo.", "The sheet has no other costs with an amount (shipping, taxes, customs, packing, bank wire, other): the PDF shows one price per product. Once you type one, it gets a row of its own, at cost.")
                : t("Aparece cuando haya un precio de venta.", "It shows once there is a sale price.")}</span>
          )}
          {splitChoice !== undefined && (
            <label className="liq-one">
              <input type="checkbox" name="noSplit" defaultChecked={splitChoice === false} onChange={(e) => setOneLine(e.currentTarget.checked)} />
              <span>{t("Mostrar al cliente un solo precio con todo incluido (sin desglose)", "Show the customer one all-in price (no split)")}</span>
            </label>
          )}
          {splitChoice !== undefined && <input type="hidden" name="splitAsk" value="1" />}
        </div>
      )}
      {ask && (
        <label className={`liq-why${v?.drop ? " on" : ""}`}>
          {v?.drop ? t("¿Por qué bajó el costo? Un costo quedó más bajo que el guardado: SOLU lo pide para guardar.", "Why did the cost go down? A cost is lower than the saved one: SOLU asks for it to save.") : t("¿Por qué cambiaron los costos? (queda con esta versión)", "Why did the costs change? (stays with this version)")}
          <input name="changeNote" maxLength={300} defaultValue={note ?? ""} placeholder={t("Ej.: nueva proforma del proveedor", "E.g.: new supplier proforma")} />
        </label>
      )}
    </div>
  );
}
