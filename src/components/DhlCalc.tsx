"use client";

import { useEffect, useRef, useState } from "react";
import { DHL_HOME, dhlProduct, pieceChargeKg, pieceFlags, roundChargeable, type DhlAuto, type DhlCurrency, type DhlError, type DhlInput, type DhlLine, type DhlNote, type DhlProduct, type DhlShipType } from "@/lib/dhl-calc";
import type { DhlBlock, DhlProductView, DhlSaved, DhlViews, DhlYearView } from "@/lib/dhl-store";
import { applyDhl, calcDhlForSheet, saveDhlSettingsAction } from "@/app/(app)/deals/dhl-actions";
import { CountryPicker } from "./CountryPicker";
import type { ToolStatus } from "@/lib/sheet-tools";

// "Calculadora DHL" above the «Envío» row of the cost sheet (owner, 2026-12-03). It lives INSIDE the sheet's form,
// so nothing here has a `name` (it is not part of what the sheet saves) and every button is type="button". The
// rates stay on the server: «Calcular DHL» asks it for the breakdown. «Aplicar al liquidador» is the only thing
// that writes in the sheet's boxes; the person then saves the sheet as always.
//
// The rate cards are of one year (owner, 2026-12-23: DHL's 2027 cards). The screen receives the cards in force
// today and, when there are any, next year's: the tick «El envío sale en {año}» changes which ones it works with.
// Inside Colombia (2027 on) DHL's rates are in pesos: the lines show pesos and the total reaches the sheet in dollars.

type Row = { qty: string; kg: string; l: string; w: string; h: string };
type Opt = DhlProductView["options"][number];
type Ticks = Record<string, string | null>;
const num = (s: string) => { const x = Number(String(s).replace(",", ".")); return Number.isFinite(x) && x > 0 ? x : 0; };
const str = (v: number | null | undefined) => (v == null || v === 0 ? "" : String(v));
const EMPTY: Row = { qty: "1", kg: "", l: "", w: "", h: "" };
/** DHL's service areas inside Colombia as people write them (DHL's sheet has them without accents). */
const AREA_NAME: Record<string, string> = { BOG: "Bogotá", MDE: "Medellín", CLO: "Cali", CTG: "Cartagena", BAQ: "Barranquilla", PEI: "Pereira", MZL: "Manizales", BGA: "Bucaramanga" };

/** Every optional surcharge of a year: its id → its name. */
function optionNames(v: DhlYearView): Map<string, string> {
  const m = new Map<string, string>();
  for (const a of v.accounts) for (const p of Object.values(a.products)) for (const o of p?.options ?? []) m.set(o.id, o.name);
  return m;
}
/** The ticked options, carried to another year's list. An id is the POSITION of the surcharge in DHL's list of one
 *  year, so each one is found again by its name, or by the name DHL gave it before or after (`renamed`: new → old).
 *  The account's own lines («a:…») are the same every year. */
function moveTicks(ticks: Ticks, nameOf: (id: string) => string | undefined, to: DhlYearView, renamed: Record<string, string>): Ticks {
  const target = [...optionNames(to)];
  const same = (a: string, b: string) => a === b || renamed[a] === b || renamed[b] === a;
  const out: Ticks = {};
  for (const [id, val] of Object.entries(ticks)) {
    if (val == null) continue;
    if (id.startsWith("a:")) { out[id] = val; continue; }
    const name = nameOf(id);
    const hit = name == null ? undefined : target.find(([tid, tn]) => tid[0] === id[0] && same(tn, name));
    if (hit) out[hit[0]] = val;
  }
  return out;
}

export function DhlCalc({ lang, dealId, quoteId, block, saveLabel, canSettings, embedded, onStatus }: {
  lang: "ES" | "EN"; dealId: string; quoteId?: string | null; block: DhlBlock;
  /** The name of the sheet's save button, to say what is left to do after applying. */
  saveLabel: string; canSettings: boolean;
  /** Inside the sheet's «Herramientas» panel: the panel already has the title and the button that opens it. */
  embedded?: boolean; onStatus?: (s: ToolStatus) => void;
}) {
  const en = lang === "EN";
  const t = (es: string, e: string) => (en ? e : es);
  const box = useRef<HTMLDivElement>(null);
  const was = block.last?.input ?? null;
  // The last calculation was for next year: its date is of that year (or, before DHL's cards of that year arrived,
  // it carried the estimated increase).
  const startNext = !!block.next && !!was && (Number(String(was.date ?? "").slice(0, 4)) === block.next.year || (was.increasePct ?? 0) > 0);
  const [views, setViews] = useState<DhlViews>({ now: block.now, next: block.next, estimateYear: block.estimateYear, estimatePct: block.estimatePct });
  const [open, setOpen] = useState(!!embedded);
  const [origin, setOrigin] = useState(block.defaults.origin);
  const [dest, setDest] = useState(block.defaults.dest);
  const [originArea, setOriginArea] = useState(was?.originArea ?? "");
  const [destArea, setDestArea] = useState(was?.destArea ?? "");
  const [miami, setMiami] = useState(was?.miami ?? false);
  const [account, setAccount] = useState(was?.account ?? "");
  const [shipType, setShipType] = useState<DhlShipType>(was?.shipType ?? "PARCEL");
  const [premium, setPremium] = useState(was?.premium ?? "");
  const [rows, setRows] = useState<Row[]>(was?.pieces.length ? was.pieces.map((p) => ({ qty: String(p.qty), kg: str(p.kg), l: str(p.l), w: str(p.w), h: str(p.h) })) : [EMPTY]);
  const [autoOff, setAutoOff] = useState<DhlAuto[]>(was?.autoOff ?? []);
  const [nextYear, setNextYear] = useState(startNext);
  const [opts, setOpts] = useState<Ticks>(() => {
    const ticks: Ticks = Object.fromEntries((was?.options ?? []).map((o) => [o.id, o.n == null ? "" : String(o.n)]));
    const saved = block.last?.result, v0 = startNext && block.next ? block.next : block.now;
    if (!saved || saved.validFrom === v0.validFrom) return ticks;
    // Saved with another year's cards: the ticks are found again by the names written on that result.
    const names = new Map(saved.lines.map((l) => [l.key, l.name]));
    return moveTicks(ticks, (id) => names.get(id), v0, { ...block.now.renamedFrom, ...(block.next?.renamedFrom ?? {}) });
  });
  const [dutiesUsd, setDutiesUsd] = useState(str(was?.dutiesTaxesUsd));
  const [declared, setDeclared] = useState(str(was?.declaredValueUsd ?? block.defaults.declaredUsd));
  const [fuel, setFuel] = useState(was?.fuelPct != null ? String(was.fuelPct) : block.settings.fuelPct != null ? String(block.settings.fuelPct) : "");
  // DHL's own quote shows the demand surcharge as one amount for the shipment: that is the way it is asked first.
  const [demandBy, setDemandBy] = useState<"TOTAL" | "KG">((was?.demandUsd ?? 0) > 0 ? "TOTAL" : (was?.demandUsdKg ?? 0) > 0 ? "KG" : "TOTAL");
  const [demand, setDemand] = useState((was?.demandUsd ?? 0) > 0 ? str(was?.demandUsd) : (was?.demandUsdKg ?? 0) > 0 ? str(was?.demandUsdKg) : "");
  const wc = was?.customs;
  const [cOn, setCOn] = useState(wc?.on ?? false);
  const [dhl24, setDhl24] = useState(wc?.dhl24 ?? false);
  const [bodAnyway, setBodAnyway] = useState(wc?.bodegajeWithDhl24 ?? false);
  const [online, setOnline] = useState(wc?.onlineProcess ?? false);
  const [parciales, setParciales] = useState(wc?.parciales ?? false);
  const [cLines, setCLines] = useState(str(wc?.lines));
  const [dutiesCop, setDutiesCop] = useState(str(wc?.dutiesTaxesCop));
  const [days, setDays] = useState(str(wc?.days));
  // One TRM for the whole block: the customs agency in pesos, and the rates inside Colombia.
  const [trm, setTrm] = useState(str(was?.trm ?? wc?.trm ?? block.trmToday?.rate ?? block.settings.trm));
  const [expItems, setExpItems] = useState<string[]>(wc?.exportItems ?? []);
  const [calc, setCalc] = useState<DhlSaved | null>(block.last);
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<DhlError[]>([]);
  const [msg, setMsg] = useState<{ good: boolean; text: string } | null>(null);
  const [toT, setToT] = useState("freightCost");
  const [toC, setToC] = useState("customsCost");
  // settings
  const [cfg, setCfg] = useState(block.settings);
  const [sAccount, setSAccount] = useState(block.settings.importAccount);
  const [sTier, setSTier] = useState(String(block.settings.tier));
  const [sIva, setSIva] = useState(String(block.settings.ivaPct));
  const [sNext, setSNext] = useState(String(block.estimatePct));
  const [flags, setFlags] = useState<Record<string, boolean>>(Object.fromEntries(block.fuelFlags.map((f) => [f.name, f.on])));
  const [sMsg, setSMsg] = useState<string | null>(null);

  const nf = (x: number) => new Intl.NumberFormat(en ? "en-US" : "es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(x);
  const cop = (x: number) => new Intl.NumberFormat(en ? "en-US" : "es-CO", { maximumFractionDigits: 2 }).format(x);
  const pc = (x: number) => new Intl.NumberFormat(en ? "en-US" : "es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(x);
  const kgf = (x: number) => new Intl.NumberFormat(en ? "en-US" : "es-CO", { maximumFractionDigits: 2 }).format(x);
  const money = (x: number, c: DhlCurrency) => (c === "COP" ? cop(x) : nf(x));
  const day = (iso: string | null) => (iso ? new Intl.DateTimeFormat(en ? "en-US" : "es-CO", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)) : "");
  const noZone = t("No está en la tabla de zonas de DHL: ese envío no se puede calcular aquí.", "It is not in DHL's zone table: that shipment cannot be calculated here.");
  const touch = () => { setStale(true); setMsg(null); };

  // The year the screen works with: today's rate cards, or next year's when the shipment leaves then.
  const v: DhlYearView = nextYear && views.next ? views.next : views.now;
  /** The year of the rate cards in use, and the year the amounts are for (different only while estimating). */
  const cardY = v.validTo.slice(0, 4);
  const est = v.increasePct > 0;
  const renamed = { ...views.now.renamedFrom, ...(views.next?.renamedFrom ?? {}) };
  const cn = (c: string) => { const x = v.countries.find((y) => y.code === c) ?? views.now.countries.find((y) => y.code === c); return x ? (en ? x.en : x.es) : c; };
  const areaName = (a: string) => a === DHL_HOME ? t("Resto de Colombia", "Rest of Colombia") : AREA_NAME[a] ?? [...v.areas, ...(views.next?.areas ?? [])].find((x) => x.code === a)?.name ?? a;
  /** One end of a saved calculation: the city inside Colombia, the country everywhere else. */
  const place = (i: DhlInput, end: "origin" | "dest") => { const a = end === "origin" ? i.originArea : i.destArea; return i.origin === i.dest && a ? areaName(a) : cn(i[end]); };
  const flipYear = (on: boolean) => {
    const to = on && views.next ? views.next : views.now;
    if (to !== v) { const names = optionNames(v); setOpts((o) => moveTicks(o, (id) => names.get(id), to, renamed)); }
    setNextYear(on); touch();
  };

  // What follows from the two countries: the product, the accounts that have it, the Miami question.
  const product: DhlProduct | null = dhlProduct(origin, dest);
  const domestic = product === "DOMESTIC";
  const accounts = product ? v.accounts.filter((a) => !!a.products[product]) : [];
  const acct = accounts.find((a) => a.account === account) ?? accounts.find((a) => a.account === cfg.importAccount) ?? accounts[0] ?? null;
  const table = acct && product ? acct.products[product] ?? null : null;
  const cur: DhlCurrency = table?.currency ?? "USD";
  const halfTo = table?.halfTo ?? 30;
  const zoneCountry = product === "EXPORT" ? dest : product === "IMPORT" ? origin : "";
  const askMiami = v.split.includes(zoneCountry);
  const productName = (p: DhlProduct) => p === "IMPORT" ? t("Importación a Colombia", "Import into Colombia") : p === "EXPORT" ? t("Exportación desde Colombia", "Export from Colombia") : p === "DOMESTIC" ? t("Envío dentro de Colombia (nacional)", "Shipment inside Colombia (domestic)") : t("Entre dos países sin pasar por Colombia (tercer país)", "Between two countries, not through Colombia (third country)");
  const premiumOn = table?.premium.includes(premium) ? premium : "";
  const ship: DhlShipType = (shipType === "ENVELOPE" && table?.envelopeMaxKg == null) || (shipType === "DOCUMENT" && table?.documentsMaxKg == null) ? "PARCEL" : shipType;
  // Inside Colombia DHL has a rate card from one year on: before it, the way out is next year's tick.
  const domesticNext = domestic && !table && !nextYear && !!views.next?.areas.length ? views.next : null;

  // The boxes, live: volumetric weight, the weight DHL charges, and the surcharges each box brings.
  const pieces = rows.map((r) => ({ qty: Math.max(1, Math.round(num(r.qty)) || 1), kg: num(r.kg), l: num(r.l), w: num(r.w), h: num(r.h) }));
  const live = pieces.map((p) => { const w = pieceChargeKg(p, v.limits.volumetricDivisorCm3PerKg, halfTo); return { ...p, ...w, ...pieceFlags(p, w.volKg, v.limits), on: p.kg > 0 }; });
  const real = live.filter((p) => p.on);
  const sumKg = real.reduce((a, p) => a + p.chargeKg * p.qty, 0);
  const chargeKg = real.length ? roundChargeable(sumKg, halfTo) : 0;
  const count = (f: (p: (typeof live)[number]) => boolean) => real.reduce((a, p) => a + (f(p) ? p.qty : 0), 0);
  const autos: { k: DhlAuto; name: string; n: number; usd: number | null; why: string }[] = [
    { k: "oversize", name: v.names.oversize, n: count((p) => p.oversize), usd: table?.auto.oversize ?? null, why: v.limits.oversizeSecondDimensionOverCm != null ? t(`el lado más largo de más de ${v.limits.oversizeAnyDimensionOverCm} cm, o el segundo de más de ${v.limits.oversizeSecondDimensionOverCm} cm`, `the longest side over ${v.limits.oversizeAnyDimensionOverCm} cm, or the second over ${v.limits.oversizeSecondDimensionOverCm} cm`) : t(`un lado de más de ${v.limits.oversizeAnyDimensionOverCm} cm`, `one side over ${v.limits.oversizeAnyDimensionOverCm} cm`) },
    { k: "overweight", name: v.names.overweight, n: count((p) => p.overweight), usd: table?.auto.overweight ?? null, why: t(`más de ${v.limits.overweightPieceOverKg} kg de peso real o volumétrico`, `over ${v.limits.overweightPieceOverKg} kg actual or volumetric`) },
    { k: "nonConveyable", name: v.names.nonConveyable, n: count((p) => p.nonConveyable), usd: table?.auto.nonConveyable ?? null, why: t(`peso real entre ${v.limits.nonConveyableWeightKg.from} y ${v.limits.nonConveyableWeightKg.to} kg`, `actual weight between ${v.limits.nonConveyableWeightKg.from} and ${v.limits.nonConveyableWeightKg.to} kg`) },
  ];
  const options: Opt[] = table?.options ?? [];
  const groups = [...new Set(options.filter((o) => o.needs !== "declaredUsd" && !o.key).map((o) => o.group))];
  const ticked = options.filter((o) => opts[o.id] != null);
  // «¿Asegurar el envío?» sits in plain sight, as in the Excel the team used; the rest stay in the optional list.
  const insure = options.find((o) => o.needs === "declaredUsd") ?? null;
  // The surcharges that move the price most (owner, 2026-12-03) are asked in plain sight too.
  const keyOpts = options.filter((o) => o !== insure && o.key);
  const listed = options.filter((o) => o !== insure && !o.key);
  const priceOf = (o: Opt) => o.exempt ? t("Esta cuenta no lo paga.", "This account does not pay it.") : o.needs === "amount" ? t("Valor variable: escríbelo.", "Variable amount: type it.")
    : !est ? o.netCharge : o.next ? t(`${o.next} (valor ${v.year} publicado por DHL)`, `${o.next} (${v.year} amount published by DHL)`) : t(`${o.netCharge} + ${pc(v.increasePct)} % (estimado ${v.year})`, `${o.netCharge} + ${pc(v.increasePct)} % (${v.year} estimate)`);
  const needLabel = (k: string) => ({ pieces: t("¿Cuántas piezas?", "How many pieces?"), units: t("¿Cuántos?", "How many?"), lines: t("Líneas de factura", "Invoice lines"), days: t("Días", "Days"), amount: t(`Valor ${cur}`, `Amount ${cur}`) }[k] ?? "");
  const optRow = (o: Opt) => {
    const on = opts[o.id] != null;
    const ask = on && !o.exempt && ["pieces", "units", "lines", "days", "amount"].includes(o.needs);
    return (
      <label key={o.id}>
        <input type="checkbox" checked={on} onChange={() => flipOpt(o.id)} />
        <span>{o.name}<small>{priceOf(o)}</small>
          {ask && <input type="number" min="0" step={o.needs === "amount" ? "0.01" : "1"} inputMode="decimal" className="dhl-n" value={opts[o.id] ?? ""} onChange={(e) => { const val = e.currentTarget.value; setOpts((x) => ({ ...x, [o.id]: val })); touch(); }} placeholder={needLabel(o.needs)} aria-label={`${o.name}: ${needLabel(o.needs)}`} />}
        </span>
      </label>
    );
  };
  const needDuties = ticked.some((o) => o.needs === "dutiesUsd" && !o.exempt);
  const customsKind = product === "IMPORT" ? "IMPORT" : product === "EXPORT" ? "EXPORT" : null;
  /** This year's customs tariff has one discount level only: DHL sent it with our discount inside. */
  const tierFixed = v.tiers.length <= 1;

  const setRow = (i: number, k: keyof Row, val: string) => { setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: val } : r))); touch(); };
  const flipOpt = (id: string) => { setOpts((o) => { const next = { ...o }; if (next[id] != null) delete next[id]; else next[id] = ""; return next; }); touch(); };

  const yearTick = (x: DhlYearView) => t(`El envío sale en ${x.year}: usar las tarifas ${x.year} de DHL`, `The shipment leaves in ${x.year}: use DHL's ${x.year} rates`);
  const errorText = (e: DhlError) => ({
    DOMESTIC: t("El origen y el destino son el mismo país: de envíos nacionales, DHL solo nos dio tarifa para los de dentro de Colombia.", "Origin and destination are the same country: of domestic shipments, DHL only gave us rates for those inside Colombia."),
    NO_DOMESTIC: t(`Las tarifas de ${e.a ?? cardY} no traen envíos dentro de Colombia.`, `The ${e.a ?? cardY} rates have no shipments inside Colombia.`) + (domesticNext ? t(` DHL nos dio esa tarifa desde ${domesticNext.year}: marca «${yearTick(domesticNext)}» para calcularlo.`, ` DHL gave us that rate from ${domesticNext.year}: tick “${yearTick(domesticNext)}” to calculate it.`) : ""),
    AREA: t("Elige la ciudad de donde sale y la ciudad a donde llega. Si no está en la lista, elige «Resto de Colombia».", "Choose the city it leaves from and the city it arrives in. If it is not on the list, choose “Rest of Colombia”."),
    TRM: t("Escribe la TRM: las tarifas dentro de Colombia están en pesos y el liquidador trabaja en dólares.", "Type the TRM: the rates inside Colombia are in pesos and the cost sheet works in dollars."),
    COUNTRY: e.a ? t(`«${cn(e.a)}» no está en la tabla de zonas de DHL: no se puede calcular.`, `“${cn(e.a)}” is not in DHL's zone table: it cannot be calculated.`) : t("Elige el país de donde sale y el país a donde llega.", "Choose the country it leaves from and the country it arrives in."),
    NO_ROUTE: t("DHL no tiene una zona para esa combinación de países.", "DHL has no zone for that pair of countries."),
    ACCOUNT: t("Esa cuenta de DHL no tiene tarifa para este tipo de envío.", "That DHL account has no rate for this kind of shipment."),
    PIECES: t("Escribe al menos una caja con su peso en kg.", "Type at least one box with its weight in kg."),
    MAX_SHIPMENT: t(`El envío pasa de ${e.a} kg de peso cobrable: DHL Express no lo recibe. Va por carga.`, `The shipment is over ${e.a} kg chargeable: DHL Express does not take it. It goes as cargo.`),
    MAX_PIECE: t(`Una caja pesa más de ${e.a} kg: DHL Express no la recibe.`, `A box weighs over ${e.a} kg: DHL Express does not take it.`),
    MAX_LENGTH: t(`Una caja mide más de ${e.a} cm en un lado: DHL Express no la recibe.`, `A box is over ${e.a} cm on one side: DHL Express does not take it.`),
    SATURDAY: t(`«${v.names.saturday}» solo se puede con un envío de hasta ${e.a?.split("/")[0]} kg y cajas de hasta ${e.a?.split("/")[1]} kg: desmárcala.`, `“${v.names.saturday}” needs a shipment of up to ${e.a?.split("/")[0]} kg and boxes of up to ${e.a?.split("/")[1]} kg: untick it.`),
    ENVELOPE: t(`El sobre admite hasta ${e.a} kg: elige «Documentos» o «Paquete».`, `The envelope takes up to ${e.a} kg: choose “Documents” or “Parcel”.`),
    NO_RATE: t("No hay tarifa para ese peso y esa zona en la tabla.", "There is no rate for that weight and zone in the table."),
  }[e.code]);
  /** `from`/`to`: the validity of the rate cards the note is about (the screen's, or a saved result's). */
  const noteText = (k: DhlNote, from: string, to: string) => {
    const thisY = to.slice(0, 4), nextY = Number(thisY) + 1;
    return {
      NO_FUEL: t("Este total no incluye el recargo por combustible. Si lo quieres sumar, escribe el % y calcula de nuevo.", "This total does not include the fuel surcharge. To add it, type the % and calculate again."),
      OUT_OF_VALIDITY: t(`Estas tarifas valen del ${from} al ${to} y la fecha del envío está por fuera: pídele a DHL las tarifas vigentes y confirma el valor.`, `These rates are valid from ${from} to ${to} and the shipment date is outside that: ask DHL for the current rates and confirm the amount.`),
      ESTIMATED_INCREASE: t(`ESTIMADO ${nextY}: el flete es la tarifa de ${thisY} más el aumento anunciado. Los recargos van con el valor de ${nextY} que DHL ya publicó; los que DHL no ha publicado, con el de ${thisY} más el aumento. La agencia de aduana va con los valores de ${thisY}. Cuando DHL entregue las tarifas de ${nextY}, se reemplazan y este aviso desaparece.`, `ESTIMATE ${nextY}: the freight is the ${thisY} rate plus the announced increase. Surcharges use the ${nextY} amount DHL has already published; those DHL has not published use the ${thisY} amount plus the increase. The customs agency uses the ${thisY} amounts. When DHL hands over the ${nextY} rates, they replace these and this notice goes away.`),
      DOCS_AS_PARCEL: t("Los documentos de más de 2 kg se cobran con la tarifa de paquete.", "Documents over 2 kg are charged at the parcel rate."),
      NO_TRM: t("Falta la TRM: la agencia de aduana queda solo en pesos y no entra en el total en USD.", "The TRM is missing: the customs agency stays in pesos only and is not in the USD total."),
      OVERWEIGHT_EXEMPT: t("Esta cuenta no paga «Pieza con sobrepeso».", "This account does not pay “Overweight piece”."),
    }[k];
  };
  const lineName = (l: DhlLine) => l.kind === "FREIGHT" ? `${t("Flete", "Freight")} · ${l.name}` : l.kind === "PREMIUM" ? t(`Entrega premium antes de las ${l.name}`, `Premium delivery before ${l.name}`) : l.kind === "FUEL" ? t("Recargo por combustible", "Fuel surcharge") : l.kind === "DEMAND" ? t("Extracargo por demanda", "Demand surcharge") : l.name;

  async function go() {
    setMsg(null); setErrors([]);
    if (!product || !acct) { setErrors([{ code: !origin || !dest || origin !== dest ? "COUNTRY" : origin === DHL_HOME ? "NO_DOMESTIC" : "DOMESTIC" }]); return; }
    const input: Partial<DhlInput> & { nextYear?: boolean } = {
      nextYear: nextYear && !!views.next,
      origin, dest, originArea: domestic ? originArea : "", destArea: domestic ? destArea : "", trm: num(trm) || null,
      miami: askMiami && miami, account: acct.account, shipType: ship, premium: premiumOn,
      pieces: real.map(({ qty, kg, l, w, h }) => ({ qty, kg, l, w, h })), autoOff,
      options: ticked.map((o) => ({ id: o.id, n: opts[o.id] ? num(opts[o.id]!) : null })),
      dutiesTaxesUsd: num(dutiesUsd), declaredValueUsd: num(declared),
      fuelPct: fuel.trim() === "" ? null : Number(fuel.replace(",", ".")), demandUsdKg: !domestic && demandBy === "KG" ? num(demand) : 0, demandUsd: !domestic && demandBy === "TOTAL" ? num(demand) : 0,
      customs: { on: cOn && !!customsKind, tier: cfg.tier, ivaPct: cfg.ivaPct, dhl24, bodegajeWithDhl24: bodAnyway, onlineProcess: online, parciales, lines: num(cLines), dutiesTaxesCop: num(dutiesCop), days: num(days), trm: num(trm) || null, exportItems: expItems },
    };
    setBusy(true);
    const r = await calcDhlForSheet(dealId, quoteId ?? null, input).catch(() => null);
    setBusy(false);
    if (!r) { setMsg({ good: false, text: t("No se pudo calcular. Intenta otra vez.", "It could not be calculated. Try again.") }); return; }
    if (!r.ok) { setErrors(r.errors); return; }
    setCalc(r.calc); setStale(false);
  }

  const FIELD: Record<string, string> = { freightCost: t("Envío", "Shipping"), customsCost: t("Aduana", "Customs"), miscCost: t("Otros", "Other") };
  async function apply() {
    if (!calc) return;
    setMsg(null);
    const form = box.current?.closest("form");
    const hasC = calc.result.customs?.subtotalUsd != null;
    const to = { transport: toT || null, customs: hasC && toC ? toC : null };
    if (!form || (!to.transport && !to.customs)) { setMsg({ good: false, text: t("Elige a qué fila pasa al menos uno de los dos valores.", "Choose the row at least one of the two amounts goes to.") }); return; }
    setBusy(true);
    const r = await applyDhl(calc.id, to).catch(() => null);
    setBusy(false);
    if (!r || !r.ok) { setMsg({ good: false, text: t("No se pudo aplicar. Intenta otra vez.", "It could not be applied. Try again.") }); return; }
    setCalc(r.calc);
    const amounts = new Map<string, number>();
    if (to.transport) amounts.set(to.transport, r.transportUsd);
    if (to.customs && r.customsUsd != null) amounts.set(to.customs, Math.round(((amounts.get(to.customs) ?? 0) + r.customsUsd) * 100) / 100);
    const done: string[] = [];
    for (const [name, value] of amounts) {
      const el = form.elements.namedItem(name) as HTMLInputElement | null;
      if (!el) continue;
      const before = Number(el.value) || 0;
      el.value = value.toFixed(2);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.classList.add("duty-set");
      done.push(before > 0 && Math.abs(before - value) > 0.005 ? t(`«${FIELD[name]}» tenía ${nf(before)} y ahora tiene ${nf(value)}`, `“${FIELD[name]}” had ${nf(before)} and now has ${nf(value)}`) : t(`«${FIELD[name]}»: ${nf(value)}`, `“${FIELD[name]}”: ${nf(value)}`));
    }
    // On the quote the sheet asks where each amount comes from: answered here when the box is empty.
    const src = (name: string, text: string) => { const el = form.elements.namedItem(name) as HTMLInputElement | null; if (el && !el.value.trim()) { el.value = text.slice(0, 200); el.dispatchEvent(new Event("input", { bubbles: true })); } };
    const res = calc.result;
    const where = `${t("Calculadora DHL", "DHL calculator")} · ${t("cuenta", "account")} ${res.account} · ${res.product} ${t("zona", "zone")} ${res.zone} · ${kgf(res.chargeableKg)} kg · ${t("tarifas", "rates")} ${res.validFrom.slice(0, 4)}`;
    if (to.transport === "freightCost") src("freightSrc", where);
    if (to.customs || to.transport === "miscCost") src("otherSrc", `${t("Agencia de aduana DHL y transporte", "DHL customs agency and transport")}: ${where}`);
    setMsg({ good: true, text: t(`Listo: ${done.join("; ")}. El total de abajo ya lo cuenta y puedes corregir la casilla a mano. Para dejarlo guardado, oprime «${saveLabel}».`, `Done: ${done.join("; ")}. The total below already counts it and you can still correct the box by hand. To keep it, press “${saveLabel}”.`) });
  }

  async function saveSettings() {
    setSMsg(null); setBusy(true);
    const changed = Object.fromEntries(block.fuelFlags.map((f) => [f.name, flags[f.name] ?? f.on]));
    const r = await saveDhlSettingsAction({ importAccount: sAccount, tier: Number(sTier), ivaPct: Number(sIva.replace(",", ".")), nextYearPct: Number(sNext.replace(",", ".")), fuelApplies: changed }).catch(() => null);
    setBusy(false);
    if (!r || !r.ok) { setSMsg(t("No se pudieron guardar los ajustes.", "The settings could not be saved.")); return; }
    setCfg(r.settings); setViews(r.views); setStale(true);
    setSMsg(t("Ajustes guardados. Valen para todos desde el próximo cálculo.", "Settings saved. They apply to everyone from the next calculation."));
  }

  const R = calc?.result ?? null;
  const C = R?.customs ?? null;
  const rc: DhlCurrency = R?.currency ?? "USD";
  const rNextY = R ? Number(R.validTo.slice(0, 4)) + 1 : 0;
  // What the panel shows on this tool's closed row.
  const lastText = calc && R ? t(`Último cálculo: transporte USD ${nf(R.transportUsd)} · ${calc.appliedAt ? "aplicado al liquidador" : "sin aplicar"}`, `Last calculation: transport USD ${nf(R.transportUsd)} · ${calc.appliedAt ? "applied to the sheet" : "not applied"}`) : null;
  useEffect(() => { onStatus?.(lastText ? { tone: "done", text: lastText } : null); }, [lastText]); // eslint-disable-line react-hooks/exhaustive-deps
  const head = (
    <div className="duty-h">
      {!embedded && <b>{t("Calculadora DHL", "DHL calculator")}</b>}
      <span className="src">{t(`Calcula lo que cobra DHL Express con las tarifas de nuestro contrato (vigentes del ${v.validFrom} al ${v.validTo}): escribes de dónde sale, a dónde llega y las cajas con su peso y medidas, y SOLU da el flete, los recargos y, en Colombia, la agencia de aduana de DHL, línea por línea. Nada se escribe en la hoja hasta que oprimas «Aplicar al liquidador».`, `Works out what DHL Express charges with our contract rates (valid ${v.validFrom} to ${v.validTo}): you type where it leaves from, where it arrives and the boxes with their weight and size, and SOLU gives the freight, the surcharges and, in Colombia, DHL's customs agency, line by line. Nothing is written on the sheet until you press “Apply to the sheet”.`)}</span>
    </div>
  );

  if (!open) {
    return (
      <div ref={box} className="duty dhl" id="calculadora-dhl">
        {head}
        <div className="duty-go">
          <button type="button" className="btn secondary" onClick={() => setOpen(true)}>{t("Abrir la calculadora DHL", "Open the DHL calculator")}</button>
          {calc && R && <span className="src">{t(`Último cálculo: transporte USD ${nf(R.transportUsd)} · ${place(calc.input, "origin")} → ${place(calc.input, "dest")} · ${kgf(R.chargeableKg)} kg · cuenta ${R.account} · tarifas ${R.validFrom.slice(0, 4)} · ${calc.userName}, ${day(calc.at)}${calc.appliedAt ? " · aplicado al liquidador" : " · sin aplicar"}`, `Last calculation: transport USD ${nf(R.transportUsd)} · ${place(calc.input, "origin")} → ${place(calc.input, "dest")} · ${kgf(R.chargeableKg)} kg · account ${R.account} · ${R.validFrom.slice(0, 4)} rates · ${calc.userName}, ${day(calc.at)}${calc.appliedAt ? " · applied to the sheet" : " · not applied"}`)}</span>}
        </div>
      </div>
    );
  }

  return (
    <div ref={box} className="duty dhl" id="calculadora-dhl" onKeyDown={(e) => { if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") e.preventDefault(); }}>
      {head}
      {!views.now.exact && <p className={`note ${views.now.increasePct > 0 ? "attn" : "risk"}`} role="status" style={{ margin: 0 }}>{views.now.increasePct > 0 ? t(`Las tarifas de ${views.now.validTo.slice(0, 4)} ya vencieron: mientras llegan las de ${views.now.year}, el flete se estima sumándoles ${pc(views.now.increasePct)} %.`, `The ${views.now.validTo.slice(0, 4)} rates have run out: until the ${views.now.year} ones arrive, the freight is estimated by adding ${pc(views.now.increasePct)} % to them.`) : noteText("OUT_OF_VALIDITY", views.now.validFrom, views.now.validTo)}</p>}

      <div className="duty-q">
        <label>{t("Sale de (país)", "Leaves from (country)")}
          <CountryPicker lang={lang} list={v.countries} canAdd={false} noMatch={noZone} value={origin} onChange={(c) => { setOrigin(c); touch(); }} label={t("País de donde sale el envío", "Country the shipment leaves from")} />
        </label>
        <label>{t("Llega a (país)", "Arrives in (country)")}
          <CountryPicker lang={lang} list={v.countries} canAdd={false} noMatch={noZone} value={dest} onChange={(c) => { setDest(c); touch(); }} label={t("País a donde llega el envío", "Country the shipment arrives in")} />
        </label>
        {accounts.length > 1 && product && (
          <label>{t("Cuenta DHL", "DHL account")}
            <select value={acct?.account ?? ""} onChange={(e) => { setAccount(e.currentTarget.value); touch(); }}>
              {accounts.map((a) => { const d = a.products[product]?.discountPct; return <option key={a.account} value={a.account}>{a.account}{d != null ? ` · ${t("descuento", "discount")} ${d} %` : ""}</option>; })}
            </select>
          </label>
        )}
        {(table?.documentsMaxKg != null || table?.envelopeMaxKg != null || !table) && (
          <label>{t("Tipo de envío", "Kind of shipment")}
            <select value={ship} onChange={(e) => { setShipType(e.currentTarget.value as DhlShipType); touch(); }}>
              <option value="PARCEL">{t("Paquete (mercancía)", "Parcel (goods)")}</option>
              {table?.documentsMaxKg != null && <option value="DOCUMENT">{t(`Documentos (hasta ${table.documentsMaxKg} kg)`, `Documents (up to ${table.documentsMaxKg} kg)`)}</option>}
              {table?.envelopeMaxKg != null && <option value="ENVELOPE">{t(`Sobre (hasta ${table.envelopeMaxKg} kg)`, `Envelope (up to ${table.envelopeMaxKg} kg)`)}</option>}
            </select>
          </label>
        )}
        {!!table?.premium.length && (
          <label>{t("Entrega premium", "Premium delivery")}
            <select value={premiumOn} onChange={(e) => { setPremium(e.currentTarget.value); touch(); }}>
              <option value="">{t("No", "No")}</option>
              {table.premium.map((p) => <option key={p} value={p}>{t(`Antes de las ${p}`, `Before ${p}`)}</option>)}
            </select>
          </label>
        )}
      </div>
      {domestic && table && (
        <div className="duty-q">
          <label>{t("Ciudad de donde sale", "City it leaves from")}
            <select value={originArea} onChange={(e) => { setOriginArea(e.currentTarget.value); touch(); }}>
              <option value="">{t("Elige la ciudad", "Choose the city")}</option>
              {v.areas.map((a) => <option key={a.code} value={a.code}>{areaName(a.code)}</option>)}
            </select>
          </label>
          <label>{t("Ciudad a donde llega", "City it arrives in")}
            <select value={destArea} onChange={(e) => { setDestArea(e.currentTarget.value); touch(); }}>
              <option value="">{t("Elige la ciudad", "Choose the city")}</option>
              {v.areas.map((a) => <option key={a.code} value={a.code}>{areaName(a.code)}</option>)}
            </select>
            <small>{t("Si la ciudad no está en la lista, elige «Resto de Colombia».", "If the city is not on the list, choose “Rest of Colombia”.")}</small>
          </label>
          <label>{t("TRM (pesos por dólar)", "TRM (pesos per dollar)")}
            <input type="number" min="0" step="0.01" inputMode="decimal" value={trm} onChange={(e) => { setTrm(e.currentTarget.value); touch(); }} />
            <small>{t("Las tarifas dentro de Colombia están en pesos: con la TRM, SOLU pasa el total a dólares para el liquidador.", "The rates inside Colombia are in pesos: with the TRM, SOLU turns the total into dollars for the cost sheet.")}{block.trmToday ? t(` TRM oficial de hoy: ${cop(block.trmToday.rate)}.`, ` Today's official TRM: ${cop(block.trmToday.rate)}.`) : ""}</small>
          </label>
        </div>
      )}
      {askMiami && (
        <label className="dhl-tick"><input type="checkbox" checked={miami} onChange={(e) => { setMiami(e.currentTarget.checked); touch(); }} /><span>{t("Zona de Miami (BCT / MIA / TMB)", "Miami area (BCT / MIA / TMB)")}<small>{t("Márcalo solo si DHL atiende esa dirección de Estados Unidos desde Boca Raton, Miami Gateway o Miami: es zona 2. El resto de Estados Unidos es zona 3.", "Tick it only if DHL serves that US address from Boca Raton, Miami Gateway or Miami: it is zone 2. The rest of the USA is zone 3.")}</small></span></label>
      )}
      {product && acct && table
        ? <p className="src" style={{ margin: 0 }}><b>{productName(product)}</b> · {table.name} · {t("cuenta", "account")} {acct.account}{table.discountPct != null ? t(` · descuento del contrato ${table.discountPct} %, que ya está dentro de la tarifa (solo para que lo sepas: no se descuenta otra vez)`, ` · contract discount ${table.discountPct} %, already inside the rate (for your information: it is not taken off again)`) : ""}{cur === "COP" ? t(" · tarifa en pesos (COP)", " · rate in pesos (COP)") : ""}</p>
        : origin && dest && origin === dest ? <p className="note attn" style={{ margin: 0 }}>{errorText({ code: origin === DHL_HOME ? "NO_DOMESTIC" : "DOMESTIC" })}</p> : null}
      {views.next && (
        <label className="dhl-tick"><input type="checkbox" checked={nextYear} onChange={(e) => flipYear(e.currentTarget.checked)} />
          {views.next.exact
            ? <span>{yearTick(views.next)}<small>{t(`DHL ya entregó sus tarifas de ${views.next.year}, que valen desde el ${views.next.validFrom}. Márcalo cuando el envío vaya a salir en ${views.next.year}: el flete, los recargos y la agencia de aduana salen con los valores de ${views.next.year}. Sin marcar, se calcula con las tarifas de ${views.now.validTo.slice(0, 4)}, que valen hasta el ${views.now.validTo}.`, `DHL has already handed over its ${views.next.year} rates, valid from ${views.next.validFrom}. Tick it when the shipment will leave in ${views.next.year}: the freight, the surcharges and the customs agency use the ${views.next.year} amounts. Unticked, it is calculated with the ${views.now.validTo.slice(0, 4)} rates, valid until ${views.now.validTo}.`)}</small></span>
            : <span>{t(`El envío sale en ${views.next.year}: sumar ${pc(views.next.increasePct)} % a la tarifa`, `The shipment leaves in ${views.next.year}: add ${pc(views.next.increasePct)} % to the rate`)}<small>{t(`DHL anunció ese aumento para ${views.next.year}. Es un estimado sobre la tarifa de ${views.next.validTo.slice(0, 4)}, hasta que lleguen las tarifas nuevas. Los recargos salen con los valores de ${views.next.year} que DHL ya publicó.`, `DHL announced that increase for ${views.next.year}. It is an estimate over the ${views.next.validTo.slice(0, 4)} rate, until the new rates arrive. Surcharges use the ${views.next.year} amounts DHL has already published.`)}</small></span>}
        </label>
      )}

      <div className="dhl-boxes">
        <b>{t("Cajas del envío", "Boxes of the shipment")}</b>
        <span className="src">{t(`Una fila por cada caja o bulto distinto. DHL cobra en cada caja el mayor entre el peso real y el volumétrico (largo × ancho × alto ÷ ${v.limits.volumetricDivisorCm3PerKg}).`, `One row per different box. DHL charges on each box the greater of the actual and the volumetric weight (length × width × height ÷ ${v.limits.volumetricDivisorCm3PerKg}).`)}</span>
        <table className="dhl-t">
          <thead><tr><th>{t("Cajas iguales", "Equal boxes")}</th><th>{t("Peso de una (kg)", "Weight of one (kg)")}</th><th>{t("Largo (cm)", "Length (cm)")}</th><th>{t("Ancho (cm)", "Width (cm)")}</th><th>{t("Alto (cm)", "Height (cm)")}</th><th className="r">{t("Volumétrico", "Volumetric")}</th><th className="r">{t("Cobra DHL", "DHL charges")}</th><th /></tr></thead>
          <tbody>
            {rows.map((r, i) => {
              const p = live[i];
              const tags = [p.oversize && t("excedida de tamaño", "oversize"), p.overweight && t("sobrepeso", "overweight"), p.nonConveyable && t("no transportable por banda", "non-conveyable")].filter(Boolean).join(" · ");
              return (
                <tr key={i}>
                  <td><input type="number" min="1" step="1" inputMode="numeric" value={r.qty} onChange={(e) => setRow(i, "qty", e.currentTarget.value)} aria-label={t(`Cajas iguales, fila ${i + 1}`, `Equal boxes, row ${i + 1}`)} /></td>
                  <td><input type="number" min="0" step="0.01" inputMode="decimal" value={r.kg} onChange={(e) => setRow(i, "kg", e.currentTarget.value)} aria-label={t(`Peso en kg, fila ${i + 1}`, `Weight in kg, row ${i + 1}`)} /></td>
                  <td><input type="number" min="0" step="0.1" inputMode="decimal" value={r.l} onChange={(e) => setRow(i, "l", e.currentTarget.value)} aria-label={t(`Largo en cm, fila ${i + 1}`, `Length in cm, row ${i + 1}`)} /></td>
                  <td><input type="number" min="0" step="0.1" inputMode="decimal" value={r.w} onChange={(e) => setRow(i, "w", e.currentTarget.value)} aria-label={t(`Ancho en cm, fila ${i + 1}`, `Width in cm, row ${i + 1}`)} /></td>
                  <td><input type="number" min="0" step="0.1" inputMode="decimal" value={r.h} onChange={(e) => setRow(i, "h", e.currentTarget.value)} aria-label={t(`Alto en cm, fila ${i + 1}`, `Height in cm, row ${i + 1}`)} /></td>
                  <td className="r mono">{p.on ? `${kgf(p.volKg)} kg` : "—"}</td>
                  <td className="r mono">{p.on ? `${kgf(p.chargeKg * p.qty)} kg` : "—"}{tags && <small>{tags}</small>}</td>
                  <td>{rows.length > 1 && <button type="button" className="link small" onClick={() => { setRows((rs) => rs.filter((_, j) => j !== i)); touch(); }}>{t("Quitar", "Remove")}</button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="duty-go">
          <button type="button" className="btn secondary sm" onClick={() => { setRows((rs) => [...rs, EMPTY]); touch(); }}>{t("+ Agregar caja", "+ Add box")}</button>
          {real.length > 0 && <span className="src">{t(`Suma ${kgf(sumKg)} kg → peso cobrable `, `Adds up to ${kgf(sumKg)} kg → chargeable weight `)}<b>{kgf(chargeKg)} kg</b>{halfTo > 300
            ? t(" (dentro de Colombia cada caja sube al medio kilo siguiente; luego se suman).", " (inside Colombia each box goes up to the next half kilo; then they are added).")
            : t(` (cada caja sube al medio kilo siguiente hasta ${halfTo} kg y, de ahí en adelante, al kilo siguiente; luego se suman).`, ` (each box goes up to the next half kilo up to ${halfTo} kg and, above that, to the next kilo; then they are added).`)}</span>}
        </div>
      </div>

      {autos.some((a) => a.n > 0) && (
        <fieldset className="duty-apps">
          <legend>{t("Recargos que salen de las cajas (desmarca el que no aplique)", "Surcharges that come from the boxes (untick what does not apply)")}</legend>
          {autos.filter((a) => a.n > 0).map((a) => (
            <label key={a.k} className={a.usd == null ? "fixed" : undefined}>
              <input type="checkbox" disabled={a.usd == null} checked={a.usd != null && !autoOff.includes(a.k)} onChange={() => { setAutoOff((o) => (o.includes(a.k) ? o.filter((x) => x !== a.k) : [...o, a.k])); touch(); }} />
              <span>{a.name}<small>{a.usd == null ? t(`${a.n} caja(s) con ${a.why}: esta cuenta no lo paga.`, `${a.n} box(es) with ${a.why}: this account does not pay it.`) : t(`${a.n} caja(s) con ${a.why} × ${cur} ${money(a.usd, cur)} = ${cur} ${money(a.n * a.usd, cur)}`, `${a.n} box(es) with ${a.why} × ${cur} ${money(a.usd, cur)} = ${cur} ${money(a.n * a.usd, cur)}`)}</small></span>
            </label>
          ))}
        </fieldset>
      )}

      <div className="duty-q">
        <label>{t("Recargo por combustible del mes (%)", "This month's fuel surcharge (%)")}
          <input type="number" min="0" max="200" step="0.01" inputMode="decimal" value={fuel} onChange={(e) => { setFuel(e.currentTarget.value); touch(); }} placeholder={t("Míralo en mydhl.express.dhl", "See mydhl.express.dhl")} />
          <small>{fuel.trim() === "" ? t("Opcional: si lo dejas vacío, el precio sale sin este recargo. DHL lo cobra sobre la tarifa ya con descuento.", "Optional: if you leave it empty, the price comes without this surcharge. DHL charges it on the rate after the discount.") : t("Es el último que se escribió: confirma que sea el de esta semana. DHL lo cobra sobre la tarifa ya con descuento.", "It is the last one typed: confirm it is this week's. DHL charges it on the rate after the discount.")}</small>
          {!domestic && fuel.trim() !== "" && Number(fuel.replace(",", ".")) > 0 && Number(fuel.replace(",", ".")) < 20 && <small className="dhl-low" role="status">{t("Este % parece bajo. En MyDHL se saca así: «Recargo por Combustible» ÷ («Cargos de transporte» − «Descuento aplicado» + «Demand Surcharge») × 100. No lo dividas por la tarifa sin descuento.", "This % looks low. In MyDHL it is worked out like this: “Recargo por Combustible” ÷ (“Cargos de transporte” − “Descuento aplicado” + “Demand Surcharge”) × 100. Do not divide it by the rate before the discount.")}</small>}
        </label>
        {!domestic && (
          <label>{t("Extracargo por demanda (USD)", "Demand surcharge (USD)")}
            <span className="dhl-pair">
              <input type="number" min="0" step="0.01" inputMode="decimal" value={demand} onChange={(e) => { setDemand(e.currentTarget.value); touch(); }} placeholder="0" />
              <select value={demandBy} onChange={(e) => { setDemandBy(e.currentTarget.value === "KG" ? "KG" : "TOTAL"); touch(); }} aria-label={t("Cómo se escribe el extracargo por demanda", "How the demand surcharge is typed")}>
                <option value="TOTAL">{t("total del envío", "shipment total")}</option>
                <option value="KG">{t("por kg", "per kg")}</option>
              </select>
            </span>
            <small>{demandBy === "TOTAL" ? t("Escribe el valor que muestra MyDHL en «Demand Surcharge». Si no hay, déjalo en 0.", "Type the amount MyDHL shows under “Demand Surcharge”. If there is none, leave it at 0.") : t("SOLU lo multiplica por el peso cobrable. Si no hay, déjalo en 0.", "SOLU multiplies it by the chargeable weight. If there is none, leave it at 0.")}</small>
          </label>
        )}
      </div>

      {insure && (
        <div className="dhl-insure">
          <label className="dhl-tick"><input type="checkbox" checked={opts[insure.id] != null} onChange={() => flipOpt(insure.id)} /><span>{t("¿Asegurar el envío? (protección del valor)", "Insure the shipment? (value protection)")}<small>{insure.exempt ? t("En esta cuenta DHL no cobra la protección del valor: sale en 0.", "On this account DHL does not charge value protection: it comes out at 0.") : t(`DHL cobra ${insure.netCharge}.`, `DHL charges ${insure.netCharge}.`)}</small></span></label>
          {opts[insure.id] != null && !insure.exempt && (
            <div className="duty-q">
              <label>{domestic ? t("Valor del envío (USD)", "Value of the shipment (USD)") : t("Valor FOB del envío (USD)", "FOB value of the shipment (USD)")}<input type="number" min="0" step="0.01" inputMode="decimal" value={declared} onChange={(e) => { setDeclared(e.currentTarget.value); touch(); }} /><small>{t("Viene con el costo de los productos guardado en la hoja: cámbialo si el envío vale otra cosa.", "It starts with the product cost saved on the sheet: change it if the shipment is worth something else.")}{cur === "COP" ? t(" SOLU lo pasa a pesos con la TRM para calcular el seguro.", " SOLU turns it into pesos with the TRM to work the insurance out.") : ""}</small></label>
            </div>
          )}
        </div>
      )}

      {keyOpts.length > 0 && (
        <fieldset className="duty-apps dhl-key">
          <legend>{t("Recargos que más cambian el precio", "Surcharges that change the price most")}</legend>
          <p className="src" style={{ margin: 0 }}>{t("Marca los que apliquen a este envío. Si no marcas ninguno, DHL no los cobra.", "Tick the ones that apply to this shipment. If you tick none, DHL does not charge them.")}</p>
          {keyOpts.map(optRow)}
        </fieldset>
      )}

      <details className="dhl-more">
        <summary>{t("Servicios y recargos opcionales", "Optional services and surcharges")}{ticked.filter((o) => listed.includes(o)).length ? ` (${ticked.filter((o) => listed.includes(o)).length})` : ""}</summary>
        {needDuties && (
          <div className="duty-q">
            <label>{t("Aranceles e impuestos (USD)", "Duties and taxes (USD)")}<input type="number" min="0" step="0.01" inputMode="decimal" value={dutiesUsd} onChange={(e) => { setDutiesUsd(e.currentTarget.value); touch(); }} /></label>
          </div>
        )}
        {groups.map((g) => (
          <fieldset key={g} className="duty-apps">
            <legend>{g}</legend>
            {listed.filter((o) => o.group === g).map(optRow)}
          </fieldset>
        ))}
      </details>

      {customsKind && (
        <div className="dhl-customs">
          <label className="dhl-tick"><input type="checkbox" checked={cOn} onChange={(e) => { setCOn(e.currentTarget.checked); touch(); }} /><span>{t("Incluir la agencia de aduana de DHL en Colombia", "Include DHL's customs agency in Colombia")}<small>{customsKind === "IMPORT" ? t("Lo que cobra DHL por nacionalizar, en pesos y sin IVA. Los aranceles y el IVA de la mercancía no se calculan aquí: van en «Impuestos».", "What DHL charges to clear customs, in pesos and before IVA. The duties and IVA on the goods are not worked out here: they go under “Taxes”.") : t("Cargos de agencia para exportar, en USD.", "Agency charges for exporting, in USD.")}</small></span></label>
          {cOn && customsKind === "IMPORT" && (
            <>
              <div className="duty-q">
                <label>{t("Líneas de la factura", "Invoice lines")}<input type="number" min="0" step="1" inputMode="numeric" value={cLines} onChange={(e) => { setCLines(e.currentTarget.value); touch(); }} /><small>{t("El reconocimiento cobra aparte desde la sexta línea.", "The inspection charges extra from the sixth line.")}</small></label>
                <label>{t("Aranceles e impuestos (COP)", "Duties and taxes (COP)")}<input type="number" min="0" step="1" inputMode="numeric" value={dutiesCop} onChange={(e) => { setDutiesCop(e.currentTarget.value); touch(); }} /><small>{t("Lo que se le paga a la DIAN, en pesos. Con 0 no se cobra la operación aduanera.", "What is paid to the DIAN, in pesos. With 0 the customs operation is not charged.")}</small></label>
                <label>{t("Días en bodega", "Days in the warehouse")}<input type="number" min="0" step="1" inputMode="numeric" value={days} onChange={(e) => { setDays(e.currentTarget.value); touch(); }} /><small>{t("Los 3 primeros no se cobran.", "The first 3 are free.")}</small></label>
                <label>{t("TRM (pesos por dólar)", "TRM (pesos per dollar)")}<input type="number" min="0" step="0.01" inputMode="decimal" value={trm} onChange={(e) => { setTrm(e.currentTarget.value); touch(); }} /><small>{block.trmToday ? t(`TRM oficial de hoy: ${cop(block.trmToday.rate)}. Puedes escribir otra.`, `Today's official TRM: ${cop(block.trmToday.rate)}. You can type another.`) : t("Escribe la tasa para pasar los pesos a dólares.", "Type the rate to turn pesos into dollars.")}</small></label>
              </div>
              <fieldset className="duty-apps">
                <legend>{t("Cómo se nacionaliza", "How it is cleared")}</legend>
                <label><input type="checkbox" checked={dhl24} onChange={(e) => { setDhl24(e.currentTarget.checked); touch(); }} /><span>{t("DHL24 descargue directo", "DHL24 direct unloading")}<small>{t("Se cobra además del agenciamiento. Con DHL24 no se cobra bodegaje.", "Charged on top of the agency fee. With DHL24 no storage is charged.")}</small></span></label>
                {dhl24 && <label><input type="checkbox" checked={bodAnyway} onChange={(e) => { setBodAnyway(e.currentTarget.checked); touch(); }} /><span>{t("Cobrar bodegaje de todos modos", "Charge storage anyway")}<small>{t("Solo si el descargue directo no se pudo hacer.", "Only if the direct unloading could not be done.")}</small></span></label>}
                <label><input type="checkbox" checked={online} onChange={(e) => { setOnline(e.currentTarget.checked); touch(); }} /><span>{t("Proceso en línea", "Online process")}<small>{t("No cuesta, y con él no se cobra el reconocimiento de mercancías.", "It is free, and with it the goods inspection is not charged.")}</small></span></label>
                <label><input type="checkbox" checked={parciales} onChange={(e) => { setParciales(e.currentTarget.checked); touch(); }} /><span>{t("Agenciamiento para parciales", "Agency fee for partial shipments")}<small>{t("Cuando DHL partió el envío en el camino.", "When DHL split the shipment on the way.")}</small></span></label>
              </fieldset>
              <p className="src" style={{ margin: 0 }}>{tierFixed
                ? t(`Descuento de agenciamiento: ${v.customsTier} %, que ya viene dentro del tarifario de aduana ${cardY} de DHL · IVA sobre la agencia: ${cfg.ivaPct} % (ajuste de la empresa, abajo).`, `Agency discount: ${v.customsTier} %, already inside DHL's ${cardY} customs tariff · IVA on the agency: ${cfg.ivaPct} % (company setting, below).`)
                : t(`Descuento de agenciamiento: ${v.customsTier} % · IVA sobre la agencia: ${cfg.ivaPct} %. Son ajustes de la empresa (abajo).`, `Agency discount: ${v.customsTier} % · IVA on the agency: ${cfg.ivaPct} %. They are company settings (below).`)}</p>
            </>
          )}
          {cOn && customsKind === "EXPORT" && (
            <fieldset className="duty-apps">
              <legend>{t("Qué se le pide a la agencia", "What is asked of the agency")}</legend>
              {v.exportItems.map((x) => (
                <label key={x.key}><input type="checkbox" checked={expItems.includes(x.key)} onChange={() => { setExpItems((a) => (a.includes(x.key) ? a.filter((k) => k !== x.key) : [...a, x.key])); touch(); }} /><span>{x.name}<small>USD {nf(x.usd)}</small></span></label>
              ))}
            </fieldset>
          )}
        </div>
      )}

      <div className="duty-go">
        <button type="button" className="btn" onClick={go} disabled={busy}>{calc ? t("Calcular DHL otra vez", "Calculate DHL again") : t("Calcular DHL", "Calculate DHL")}</button>
        {busy && <span className="wl-wait" role="status"><span className="wl-spin" aria-hidden /></span>}
        {stale && calc && <span className="src warn-text">{t("Cambiaste algo: el resultado de abajo es del cálculo anterior. Vuelve a calcular.", "You changed something: the result below is from the previous calculation. Calculate again.")}</span>}
      </div>
      {errors.length > 0 && <div className="note risk" role="alert" style={{ margin: 0 }}><ul>{errors.map((e, i) => <li key={i}>{errorText(e)}</li>)}</ul></div>}

      {calc && R && (
        <div className={`duty-res${stale ? " dhl-stale" : ""}`}>
          <div className="duty-meta">
            <b>{t("Resultado", "Result")}: {place(calc.input, "origin")} → {place(calc.input, "dest")} · {productName(R.product)}</b>
            <span className="src">{t(`Cuenta ${R.account}${R.discountPct != null ? ` (descuento ${R.discountPct} % ya incluido)` : ""} · tarifas ${R.validFrom.slice(0, 4)} · zona ${R.zone} · ${R.pieceCount} caja(s) · peso real ${kgf(R.actualKg)} kg · volumétrico ${kgf(R.volumetricKg)} kg · cobrable ${kgf(R.chargeableKg)} kg · ${calc.userName}, ${day(calc.at)}`, `Account ${R.account}${R.discountPct != null ? ` (discount ${R.discountPct} % already included)` : ""} · ${R.validFrom.slice(0, 4)} rates · zone ${R.zone} · ${R.pieceCount} box(es) · actual ${kgf(R.actualKg)} kg · volumetric ${kgf(R.volumetricKg)} kg · chargeable ${kgf(R.chargeableKg)} kg · ${calc.userName}, ${day(calc.at)}`)}</span>
          </div>
          {R.notes.filter((k) => k !== "OVERWEIGHT_EXEMPT").map((k) => <p key={k} className={`note ${k === "OUT_OF_VALIDITY" ? "risk" : "attn"}${k === "ESTIMATED_INCREASE" ? " dhl-est" : ""}`} role="status" style={{ margin: 0 }}>{noteText(k, R.validFrom, R.validTo)}</p>)}
          <table className="duty-lines dhl-lines">
            <tbody>
              {R.pieces.map((p, i) => (
                <tr key={`p${i}`} className="dhl-piece"><td colSpan={2}>{t("Caja", "Box")} {i + 1}{p.qty > 1 ? ` × ${p.qty}` : ""}: {kgf(p.l)} × {kgf(p.w)} × {kgf(p.h)} cm · {t("real", "actual")} {kgf(p.kg)} kg · {t("volumétrico", "volumetric")} {kgf(p.volKg)} kg</td><td className="r mono">{kgf(p.chargeKg * p.qty)} kg</td></tr>
              ))}
              {R.lines.map((l) => (
                <tr key={l.key}>
                  <td>{lineName(l)}{l.kind === "FREIGHT" && R.discountPct != null && R.discountPct < 100 && R.tableFreight > 0 && <small>{t(`Como en el Excel: tarifa pública ≈ ${money(R.tableFreight / (1 - R.discountPct / 100), rc)} − descuento ${R.discountPct} % = ${money(R.tableFreight, rc)}${R.increasePct > 0 ? `, más ${pc(R.increasePct)} % de aumento ${rNextY}` : ""}`, `As in the Excel: public rate ≈ ${money(R.tableFreight / (1 - R.discountPct / 100), rc)} − discount ${R.discountPct} % = ${money(R.tableFreight, rc)}${R.increasePct > 0 ? `, plus the ${pc(R.increasePct)} % ${rNextY} increase` : ""}`)}</small>}{l.exempt && <small>{t("Esta cuenta no lo paga.", "This account does not pay it.")}</small>}{l.kind !== "FREIGHT" && l.kind !== "FUEL" && !l.exempt && <small>{l.fuel ? t("paga combustible", "fuel applies") : t("no paga combustible", "no fuel")}</small>}</td>
                  <td className="r">{l.detail}{l.kind !== "FREIGHT" && l.basis && <small className="dhl-basis">{l.basis === "PUBLISHED" ? t(`valor ${rNextY} de DHL`, `DHL's ${rNextY} amount`) : t(`estimado ${rNextY}`, `${rNextY} estimate`)}</small>}</td>
                  <td className="r mono">{money(l.amount, rc)}</td>
                </tr>
              ))}
              {rc === "COP"
                ? <>
                    <tr className="dhl-tot"><td colSpan={2}>{t("Total transporte DHL (COP)", "DHL transport total (COP)")}</td><td className="r mono">{cop(R.transportLocal ?? 0)}</td></tr>
                    <tr className="dhl-tot"><td colSpan={2}>{t("Total transporte DHL (USD)", "DHL transport total (USD)")}<small>{t(`A la TRM ${cop(R.trm ?? 0)}`, `At TRM ${cop(R.trm ?? 0)}`)}</small></td><td className="r mono">{nf(R.transportUsd)}</td></tr>
                  </>
                : <tr className="dhl-tot"><td colSpan={2}>{t("Total transporte DHL (USD)", "DHL transport total (USD)")}</td><td className="r mono">{nf(R.transportUsd)}</td></tr>}
              {C && C.lines.map((l) => (
                <tr key={`c-${l.key}`}><td>{l.name}</td><td className="r">{l.detail}</td><td className="r mono">{C.currency === "COP" ? cop(l.amount) : nf(l.amount)}</td></tr>
              ))}
              {C && <tr className="dhl-tot"><td colSpan={2}>{t(`Subtotal agencia de aduana (${C.currency}), sin IVA`, `Customs agency subtotal (${C.currency}), before IVA`)}{C.currency === "COP" && <small>{C.subtotalUsd != null ? t(`A la TRM ${cop(C.trm ?? 0)} = USD ${nf(C.subtotalUsd)}`, `At TRM ${cop(C.trm ?? 0)} = USD ${nf(C.subtotalUsd)}`) : noteText("NO_TRM", R.validFrom, R.validTo)}</small>}</td><td className="r mono">{C.currency === "COP" ? cop(C.subtotal) : nf(C.subtotal)}</td></tr>}
              {C && C.ivaPct > 0 && <tr><td colSpan={2}>{t(`IVA ${C.ivaPct} % sobre la agencia (no entra en el total en USD)`, `IVA ${C.ivaPct} % on the agency (not in the USD total)`)}<small>{t(`Con IVA: ${C.currency} ${C.currency === "COP" ? cop(C.total) : nf(C.total)}`, `With IVA: ${C.currency} ${C.currency === "COP" ? cop(C.total) : nf(C.total)}`)}</small></td><td className="r mono">{C.currency === "COP" ? cop(C.iva) : nf(C.iva)}</td></tr>}
              <tr className="dhl-tot big"><td colSpan={2}>{t("Total DHL (USD)", "DHL grand total (USD)")}<small>{C ? t("transporte + agencia de aduana sin IVA", "transport + customs agency before IVA") : t("solo transporte", "transport only")}</small></td><td className="r mono">{nf(R.grandUsd)}</td></tr>
            </tbody>
          </table>

          <div className="dhl-apply">
            <b>{t("Aplicar al liquidador", "Apply to the sheet")}</b>
            <div className="duty-q">
              <label>{t(`Transporte DHL, USD ${nf(R.transportUsd)}, pasa a`, `DHL transport, USD ${nf(R.transportUsd)}, goes to`)}
                <select value={toT} onChange={(e) => setToT(e.currentTarget.value)}>
                  <option value="freightCost">{t("Fila «Envío»", "Row “Shipping”")}</option>
                  <option value="miscCost">{t("Fila «Otros»", "Row “Other”")}</option>
                  <option value="">{t("No pasarlo", "Do not copy it")}</option>
                </select>
              </label>
              {C?.subtotalUsd != null && (
                <label>{t(`Agencia de aduana DHL, USD ${nf(C.subtotalUsd)}, pasa a`, `DHL customs agency, USD ${nf(C.subtotalUsd)}, goes to`)}
                  <select value={toC} onChange={(e) => setToC(e.currentTarget.value)}>
                    <option value="customsCost">{t("Fila «Aduana»", "Row “Customs”")}</option>
                    <option value="miscCost">{t("Fila «Otros»", "Row “Other”")}</option>
                    <option value="">{t("No pasarla", "Do not copy it")}</option>
                  </select>
                </label>
              )}
            </div>
            <div className="duty-go">
              <button type="button" className="btn" onClick={apply} disabled={busy || stale}>{t("Aplicar al liquidador", "Apply to the sheet")}</button>
              <span className="src">{t("Reemplaza lo que tenga esa fila (si los dos van a «Otros», se suman). La fila se puede seguir corrigiendo a mano.", "It replaces what that row has (if both go to “Other”, they are added). The row can still be corrected by hand.")}{calc.appliedAt ? t(` Aplicado por ${calc.appliedBy ?? ""} · ${day(calc.appliedAt)}.`, ` Applied by ${calc.appliedBy ?? ""} · ${day(calc.appliedAt)}.`) : ""}</span>
            </div>
          </div>
        </div>
      )}
      {msg && <p className={`note ${msg.good ? "okn" : "risk"}`} role="status" style={{ margin: 0 }}>{msg.text}</p>}

      <details className="dhl-more">
        <summary>{t("Ajustes de la calculadora DHL", "DHL calculator settings")}</summary>
        {canSettings ? (
          <>
            <div className="duty-q">
              <label>{t("Cuenta de importación que se ofrece primero", "Import account offered first")}
                <select value={sAccount} onChange={(e) => setSAccount(e.currentTarget.value)}>{block.importAccounts.map((a) => <option key={a.account} value={a.account}>{a.account}{a.discountPct != null ? ` · ${a.discountPct} %` : ""}</option>)}</select>
              </label>
              <label>{t("Descuento de agenciamiento aduanero", "Customs agency discount")}
                <select value={sTier} onChange={(e) => setSTier(e.currentTarget.value)}>{block.allTiers.map((x) => <option key={x} value={x}>{x} %</option>)}</select>
                {tierFixed && <small>{t(`El tarifario de aduana ${cardY} de DHL ya trae el ${v.customsTier} % de descuento: este ajuste no lo cambia.`, `DHL's ${cardY} customs tariff already carries the ${v.customsTier} % discount: this setting does not change it.`)}</small>}
              </label>
              <label>{t("IVA sobre la agencia de aduana (%)", "IVA on the customs agency (%)")}
                <input type="number" min="0" max="100" step="0.01" inputMode="decimal" value={sIva} onChange={(e) => setSIva(e.currentTarget.value)} />
              </label>
              <label>{t(`Aumento estimado de tarifas para ${views.estimateYear} (%)`, `Estimated rate increase for ${views.estimateYear} (%)`)}
                <input type="number" min="0" max="100" step="0.01" inputMode="decimal" value={sNext} onChange={(e) => setSNext(e.currentTarget.value)} />
                <small>{t(`Se suma al flete de un envío de ${views.estimateYear} mientras DHL no haya entregado las tarifas de ese año. Con 0 no se estima.`, `Added to the freight of a ${views.estimateYear} shipment while DHL has not handed over that year's rates. With 0 nothing is estimated.`)}</small>
              </label>
            </div>
            <fieldset className="duty-apps">
              <legend>{t("A qué recargos se les cobra el combustible", "Which surcharges the fuel % applies to")}</legend>
              {block.fuelFlags.map((f) => (
                <label key={f.name}><input type="checkbox" checked={flags[f.name] ?? f.on} onChange={(e) => { const on = e.currentTarget.checked; setFlags((x) => ({ ...x, [f.name]: on })); }} /><span>{f.name}</span></label>
              ))}
            </fieldset>
            <div className="duty-go">
              <button type="button" className="btn secondary sm" onClick={saveSettings} disabled={busy}>{t("Guardar ajustes DHL", "Save DHL settings")}</button>
              <span className="src">{sMsg ?? t("El flete y la entrega premium siempre pagan combustible. Estos ajustes valen para toda la empresa.", "Freight and premium delivery always pay fuel. These settings apply to the whole company.")}</span>
            </div>
          </>
        ) : (
          <p className="src" style={{ margin: 0 }}>{t(`Cuenta de importación que se ofrece primero: ${cfg.importAccount} · descuento de agenciamiento aduanero: ${v.customsTier} % · IVA sobre la agencia: ${cfg.ivaPct} %. Los cambia Gerencia, Dirección Comercial, Finanzas o Administración.`, `Import account offered first: ${cfg.importAccount} · customs agency discount: ${v.customsTier} % · IVA on the agency: ${cfg.ivaPct} %. Changed by Management, Commercial Direction, Finance or Administration.`)}</p>
        )}
      </details>
    </div>
  );
}
