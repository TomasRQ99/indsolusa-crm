// DHL cost calculator of the cost sheet (owner, 2026-12-03): the freight, the surcharges and, in Colombia, DHL's
// customs agency charges, worked out from Importsoluciones' contract rate cards instead of being looked up by hand.
//
// Pure: no database, no file reads. Every number comes from the tariff file handed in (prisma/data/dhl-tarifas*.json,
// one per year, generated from DHL's own Excel files); nothing here retypes a rate. The rate tables are NET: the
// account's discount is already inside them and is never applied again.
//
// 2027 (owner, 2026-12-23: DHL's rate cards of the year): eight zones instead of seven, surcharges under new names
// (the file says which: `names`, `renamedFrom`), the customs tariff with our discount already inside, and a rate
// card for shipments INSIDE Colombia, in pesos (product DOMESTIC).
//
// ASSUMPTIONS that DHL's files do not state (owner: "keep each one in a single clearly named place"; to be confirmed
// against real DHL invoices). Each has its own function or constant below, marked ASSUMPTION n:
//   1. Chargeable weight = greater of actual and volumetric PER PIECE, rounded up PER PIECE, then summed → pieceChargeKg()
//   2. Which surcharges the fuel % applies to                                              → FUEL_APPLIES_BY_DEFAULT
//   3. Bodegaje uses the chargeable weight and is skipped with DHL24 descargue directo     → bodegajeCop()
//   4. The customs discount tier changes only agenciamiento and DHL24                      → tierValues()
//   5. A piece that is oversize or overweight never pays "non-conveyable", even when the
//      account is exempt from the overweight charge                                        → pieceFlags()
//   6. Inside Colombia: the same rules for the boxes, every weight up to the next half kilo
//      (the table has a row every half kilo), no demand surcharge, pesos turned into
//      dollars with the TRM typed                                                          → DOMESTIC in dhlCalc()

// ---------- the tariff file ----------
type Calc =
  | { type: "perShipment"; usd: number } | { type: "perPiece"; usd: number } | { type: "per100Flyers"; usd: number } | { type: "perReport"; usd: number }
  | { type: "perKgWithMin"; usdPerKg: number; minUsd: number } | { type: "percentWithMin"; percent: number; minUsd: number }
  | { type: "greaterOfFixedOrPercentOfValue"; fixedUsd: number; percent: number }
  | { type: "perLineAfter"; usdPerLine: number; freeLines: number }
  | { type: "perDayAfterFreeDays"; usdPerShipmentPerDay: number; usdPerKgPerDay: number; freeDays: number }
  /** GoGreen Plus from 2027: USD per kg from the region of the origin country to the region of the destination. */
  | { type: "perKgByRegion"; usdPerKg: Record<string, Record<string, number>>; regionOf: Record<string, string> }
  | { type: "manual" };
export type DhlPublished = { group: string; name: string; description?: string; netCharge?: string; calc: Calc };
type Adder = { fromKg: number; toKg: number; stepKg: number; usdPerStep: number[] };
type AccountTerms = {
  shipmentValueProtection?: { exempt?: boolean }; oversizePiece?: { usdPerPiece?: number };
  overweightPiece?: { exempt?: boolean; usdPerPiece?: number };
  goGreenPlus?: { exempt?: boolean }; goGreenPlusCarbonReduced?: { usdPerKg?: number };
};
export type DhlCurrency = "USD" | "COP";
export type DhlRateTable = {
  name: string; zoning: "tdi" | "thirdCountry" | "domestic"; zoneLabels: string[];
  envelope: { maxKg: number; usd: number[] } | null;
  documents: Record<string, number[]> | null; parcels: Record<string, number[]>;
  adders: Adder[]; premium: Record<string, number>;
  /** The currency of the table and of its surcharges. Missing = USD (every table of 2026). The fields called `usd`
   *  hold that currency's amounts. */
  currency?: DhlCurrency;
  /** The contract discount already inside this table, % (2027 on; before, the account's first). */
  discountPercent?: number;
  /** Weights go up to the next half kilo until here, and to the next whole kilo above. Missing = 30. */
  halfKgStepsUpToKg?: number;
  /** This rate card's own terms (2027 on: an account's import card and its domestic card differ). */
  accountSurcharges?: AccountTerms;
};
type CustomsItem = { key: string; name: string; cop?: number; usd?: number; freeLines?: number; percentOfDutiesAndTaxes?: number; minCop?: number; copPerDay?: number; copPerKgPerDay?: number; chargedFromDay?: number };
export type DhlNameKey = "oversize" | "overweight" | "nonConveyable" | "fuel" | "saturday" | "goGreen" | "demand" | "goGreenReduced";
export type DhlTariff = {
  meta: { title: string; validFrom: string; validTo: string; ratecardAsOf?: string };
  /** What DHL calls, this year, the surcharges the calculator needs to recognise. Missing keys take DHL_NAMES. */
  names?: Partial<Record<DhlNameKey, string>>;
  /** Surcharges DHL renamed: this year's name → the name it had. */
  renamedFrom?: Record<string, string>;
  limits: {
    volumetricDivisorCm3PerKg: number; maxShipmentKg: number; maxPieceKg: number; maxPieceLengthCm: number;
    oversizeAnyDimensionOverCm: number; oversizeSecondDimensionOverCm?: number; overweightPieceOverKg: number; nonConveyableWeightKg: { from: number; to: number };
    saturdayDelivery: { maxShipmentKg: number; maxPieceKg: number };
  };
  accounts: Record<string, { discountPercentAlreadyApplied?: Record<string, number>; products: Record<string, DhlRateTable>; accountSurcharges?: AccountTerms }>;
  zones: {
    tdi: { countries: Record<string, { name: string; zone: number; zoneByServiceArea?: Record<string, number> }> };
    thirdCountry: { countries: Record<string, { name: string; zone: number }>; matrix: Record<string, Record<string, string>> };
    /** Inside Colombia (2027 on): DHL's service area of each end → zone; the two zones → the rate zone (A–C). */
    domestic?: { country?: string; areas: Record<string, { name: string; zone: number }>; matrix: Record<string, Record<string, string>> };
  };
  publishedSurchargesUsd: DhlPublished[];
  /** DHL's published list for shipments inside Colombia, in pesos. */
  publishedSurchargesCop?: DhlPublished[];
  /** Newer values of surcharges of the published list (DHL's public page), by name, in force from `validFrom`. */
  surchargeRevisions?: { validFrom: string; source?: string; items: { name: string; netCharge?: string; calc: Calc }[] }[];
  /** Names of the published list shown in plain sight, outside the optional list (owner, 2026-12-03). */
  highlightedSurcharges?: string[];
  customsColombia: {
    import: CustomsItem[]; export: CustomsItem[];
    /** The discount already inside this year's customs tariff (2027: DHL sent it with our 30 %). */
    discountPercentAlreadyApplied?: number;
    agenciamientoDiscountTiers: Record<string, { agenciamientoDepositoCop: number; dhl24DescargueDirectoCop: number }>;
  };
};

// ---------- what the person enters ----------
export type DhlProduct = "EXPORT" | "IMPORT" | "THIRD_COUNTRY" | "DOMESTIC";
export type DhlShipType = "PARCEL" | "DOCUMENT" | "ENVELOPE";
export type DhlAuto = "oversize" | "overweight" | "nonConveyable";
export type DhlPieceIn = { qty: number; kg: number; l: number; w: number; h: number };
export type DhlCustomsIn = {
  on: boolean;
  /** IMPORT (COP) */
  tier: number; dhl24: boolean; bodegajeWithDhl24: boolean; onlineProcess: boolean; lines: number; dutiesTaxesCop: number; days: number; parciales: boolean;
  trm: number | null; ivaPct: number;
  /** EXPORT (USD): keys of customsColombia.export */
  exportItems: string[];
};
export type DhlInput = {
  /** The day the rates are taken for, yyyy-mm-dd: today, or the first day of next year when the person says the
   *  shipment leaves then. Checked against the validity of the rate cards. */
  date: string;
  origin: string; dest: string;
  /** Inside Colombia: DHL's service area of each end (BOG, MDE… or CO for the rest of the country). */
  originArea?: string; destArea?: string;
  /** The US end is served by Boca Raton (BCT), Miami Gateway (MIA) or Miami (TMB). */
  miami: boolean;
  account: string; shipType: DhlShipType;
  /** "" or a key of the product's premium table ("9:00", "10:30", "12:00"). */
  premium: string;
  pieces: DhlPieceIn[];
  /** Automatic surcharges the person unticked. */
  autoOff: DhlAuto[];
  /** Optional surcharges ticked. `n` is what that surcharge needs: pieces, lines, days, units or the amount typed. */
  options: { id: string; n: number | null }[];
  dutiesTaxesUsd: number; declaredValueUsd: number;
  /** Monthly fuel %, typed. Null = not typed: the result comes without fuel, and says so. */
  fuelPct: number | null;
  demandUsdKg: number;
  /** Demand surcharge as ONE amount for the whole shipment (what DHL's own quote shows). Over 0 = used instead of the per-kg rate. */
  demandUsd?: number;
  /** Estimated yearly increase over the rate tables, % (owner, 2026-12-03: "in 2027 the prices will increase
   *  7,70 %"). 0 = the tables as they are. Applied to the freight, the premium delivery and every surcharge
   *  DHL has not published a newer value for (see dhlSurcharges); the result says it is an estimate. Only used
   *  for a year DHL has not sent the rate cards of. */
  increasePct: number;
  /** Settings: surcharge name → the fuel % applies to it. Missing names take FUEL_APPLIES_BY_DEFAULT. */
  fuelApplies: Record<string, boolean>;
  /** Pesos per dollar, for a shipment priced in pesos (inside Colombia). The customs block keeps its own. */
  trm?: number | null;
  customs: DhlCustomsIn;
};

// ---------- what comes out ----------
export type DhlLine = { key: string; kind: "FREIGHT" | "PREMIUM" | "AUTO" | "OPTION" | "DEMAND" | "FUEL"; name: string; detail: string; amount: number; fuel: boolean; exempt?: boolean;
  /** Next year's amount: PUBLISHED = the value DHL already published, ESTIMATED = this year's value plus the increase. */
  basis?: DhlBasis };
export type DhlBasis = "PUBLISHED" | "ESTIMATED";
export type DhlCustomsLine = { key: string; name: string; detail: string; amount: number };
export type DhlPieceOut = DhlPieceIn & { volKg: number; rawKg?: number; chargeKg: number; oversize: boolean; overweight: boolean; nonConveyable: boolean };
export type DhlError = { code: "DOMESTIC" | "NO_DOMESTIC" | "AREA" | "TRM" | "COUNTRY" | "NO_ROUTE" | "ACCOUNT" | "PIECES" | "MAX_SHIPMENT" | "MAX_PIECE" | "MAX_LENGTH" | "SATURDAY" | "ENVELOPE" | "NO_RATE"; a?: string };
export type DhlNote = "NO_FUEL" | "OUT_OF_VALIDITY" | "ESTIMATED_INCREASE" | "DOCS_AS_PARCEL" | "NO_TRM" | "OVERWEIGHT_EXEMPT";
export type DhlResult = {
  ok: true;
  product: DhlProduct; account: string; discountPct: number | null; zone: string; shipType: DhlShipType;
  /** The freight of the rate table before the estimated increase, and the increase applied (0 = none). */
  tableFreight: number; increasePct: number;
  pieces: DhlPieceOut[]; pieceCount: number; actualKg: number; volumetricKg: number; sumKg: number; chargeableKg: number;
  /** The currency of `lines`, `fuelBase` and `transportLocal`. Missing (calculations saved before 2027) = USD. */
  currency?: DhlCurrency;
  lines: DhlLine[]; fuelPct: number | null; fuelBase: number;
  /** The transport total in the table's currency, and the TRM that turned pesos into `transportUsd`. */
  transportLocal?: number; trm?: number | null;
  transportUsd: number;
  customs: null | { currency: "COP" | "USD"; lines: DhlCustomsLine[]; subtotal: number; ivaPct: number; iva: number; total: number; trm: number | null; subtotalUsd: number | null };
  /** Transport + customs agency before IVA, in USD. */
  grandUsd: number;
  notes: DhlNote[]; validFrom: string; validTo: string;
} | { ok: false; errors: DhlError[] };

const r2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;
const sum = (xs: number[]) => r2(xs.reduce((a, x) => a + Math.round(x * 100), 0) / 100);
const up = (s: string) => s.trim().toUpperCase();
/** Where the accounts are: into it is an import, out of it an export, inside it a domestic shipment. */
export const DHL_HOME = "CO";

// ---------- names of DHL's published list this file needs to recognise ----------
/** The names of 2026. A year's file says its own in `names` (DHL renamed several in 2027): use dhlNames(). `demand`
 *  and `goGreenReduced` are the calculator's own labels: they are not rows of the published list. */
export const DHL_NAMES: Record<DhlNameKey, string> = {
  oversize: "PIEZA EXCEDIDA DE TAMAÑO",
  overweight: "PIEZA CON SOBREPESO",
  nonConveyable: "NON-CONVEYABLE PIECE - WEIGHT",
  fuel: "CARGO ADICIONAL POR COMBUSTIBLE",
  saturday: "ENTREGA DÍA SÁBADO",
  goGreen: "GOGREEN PLUS",
  demand: "EXTRACARGO POR DEMANDA",
  goGreenReduced: "GOGREEN PLUS - CARBON REDUCED",
};
export const dhlNames = (t: Pick<DhlTariff, "names">): Record<DhlNameKey, string> => ({ ...DHL_NAMES, ...(t.names ?? {}) });

/** ASSUMPTION 2. The fuel % is charged on the freight, the premium delivery and the transport-related surcharges
 *  named here. Everything else (customs services, insurance, documentation) is left out. Changeable per surcharge
 *  in the calculator's settings. A renamed surcharge keeps what its old name had (see fuelAppliesTo). */
export const FUEL_APPLIES_BY_DEFAULT: readonly string[] = [
  DHL_NAMES.oversize, DHL_NAMES.overweight, DHL_NAMES.nonConveyable, "NON-CONVEYABLE PIECE - IRREGULAR", "PALLET NO APILABLE",
  "RECOLECCIÓN EN AREA REMOTA", "ENTREGA EN AREA REMOTA", DHL_NAMES.saturday, "RECOLECCIÓN DEDICADA", "ENTREGA DEDICADA", DHL_NAMES.demand,
];
export function fuelAppliesTo(name: string, settings: Record<string, boolean>, renamedFrom: Record<string, string> = {}): boolean {
  const old = renamedFrom[name];
  return settings[name] ?? (old != null ? settings[old] : undefined) ?? (FUEL_APPLIES_BY_DEFAULT.includes(name) || (old != null && FUEL_APPLIES_BY_DEFAULT.includes(old)));
}

// ---------- product, account, zone ----------
/** Colombia is where the accounts are: into it is IMPORT, out of it EXPORT, between two other countries
 *  THIRD_COUNTRY, and inside it DOMESTIC. Inside any other country there is no rate: null. */
export function dhlProduct(origin: string, dest: string): DhlProduct | null {
  const o = up(origin), d = up(dest);
  if (!o || !d) return null;
  if (o === d) return o === DHL_HOME ? "DOMESTIC" : null;
  return d === DHL_HOME ? "IMPORT" : o === DHL_HOME ? "EXPORT" : "THIRD_COUNTRY";
}

export const dhlAccountsFor = (t: DhlTariff, product: DhlProduct) => Object.keys(t.accounts).filter((a) => !!t.accounts[a].products[product]);

/** The zone label of the rate table, or null when a country (or, inside Colombia, a service area) is not in DHL's
 *  zone table. */
export function dhlZone(t: DhlTariff, product: DhlProduct, origin: string, dest: string, miami: boolean, areas?: { from?: string; to?: string }): string | null {
  const o = up(origin), d = up(dest);
  if (product === "DOMESTIC") {
    const dom = t.zones.domestic;
    const zo = dom?.areas[up(areas?.from ?? "")]?.zone, zd = dom?.areas[up(areas?.to ?? "")]?.zone;
    return !dom || zo == null || zd == null ? null : dom.matrix[String(zo)]?.[String(zd)] ?? null;
  }
  if (product === "THIRD_COUNTRY") {
    const zo = t.zones.thirdCountry.countries[o]?.zone, zd = t.zones.thirdCountry.countries[d]?.zone;
    return zo == null || zd == null ? null : t.zones.thirdCountry.matrix[String(zo)]?.[String(zd)] ?? null;
  }
  const c = t.zones.tdi.countries[product === "EXPORT" ? d : o];
  if (!c) return null;
  const area = miami && c.zoneByServiceArea ? Object.values(c.zoneByServiceArea)[0] : undefined;
  return String(area ?? c.zone);
}

/** True when the country that sets the zone has a service-area split (today only the USA: Miami area = zone 2). */
export function dhlHasAreaSplit(t: DhlTariff, product: DhlProduct | null, origin: string, dest: string): boolean {
  if (!product || product === "THIRD_COUNTRY" || product === "DOMESTIC") return false;
  return !!t.zones.tdi.countries[up(product === "EXPORT" ? dest : origin)]?.zoneByServiceArea;
}

// ---------- weight ----------
/** Up to this weight a table has a row every half kilo; above it, every whole kilo. */
export const DHL_HALF_KG_UP_TO = 30;
/** ASSUMPTION 1. Each piece is charged by the greater of its actual and its volumetric weight, ROUNDED UP PIECE BY
 *  PIECE (owner, 2026-12-03: "round each box", as the team's Excel did), and the pieces are then added. `rawKg` is
 *  the greater weight before rounding. */
export function pieceChargeKg(p: DhlPieceIn, divisor: number, halfTo: number = DHL_HALF_KG_UP_TO): { volKg: number; rawKg: number; chargeKg: number } {
  const volKg = (p.l * p.w * p.h) / divisor;
  const rawKg = Math.max(p.kg, volKg);
  return { volKg, rawKg, chargeKg: roundChargeable(rawKg, halfTo) };
}

/** Up to 30 kg a weight goes up to the next half kilo; above 30 kg, to the next whole kilo. Applied to each piece,
 *  and once more to their sum (two half kilos can add up past 30 kg, where the table has whole kilos only). A table
 *  with half kilos further up (inside Colombia: all the way) says so in `halfKgStepsUpToKg`. */
export function roundChargeable(totalKg: number, halfTo: number = DHL_HALF_KG_UP_TO): number {
  const x = Math.round(totalKg * 1e6) / 1e6;
  return x <= halfTo ? Math.ceil(x * 2 - 1e-9) / 2 : Math.ceil(x - 1e-9);
}

/** ASSUMPTION 5. Oversize: the longest side over the limit, or the second-longest over its own limit when the file
 *  has one (owner, 2026-12-03: apply DHL's "second-longest side over 80 cm"). Overweight: actual or volumetric weight over the limit.
 *  Non-conveyable: actual weight inside DHL's band, and never on a piece that is already oversize or overweight
 *  (even when the account does not pay the overweight charge). */
export function pieceFlags(p: DhlPieceIn, volKg: number, lim: DhlTariff["limits"]) {
  const sides = [p.l, p.w, p.h].sort((a, b) => b - a);
  const oversize = sides[0] > lim.oversizeAnyDimensionOverCm || (lim.oversizeSecondDimensionOverCm != null && sides[1] > lim.oversizeSecondDimensionOverCm);
  const overweight = Math.max(p.kg, volKg) > lim.overweightPieceOverKg;
  const nonConveyable = !oversize && !overweight && p.kg >= lim.nonConveyableWeightKg.from && p.kg <= lim.nonConveyableWeightKg.to;
  return { oversize, overweight, nonConveyable };
}

// ---------- freight ----------
/** Net freight for a chargeable weight in one zone. Up to 70 kg it is a row of the table (the 10–70 kg adders are
 *  already inside those rows). Above: the 70 kg price plus the per-kilo adders of 70.1–300 and 300.1+. */
export function dhlFreight(table: DhlRateTable, zone: string, kg: number, shipType: DhlShipType = "PARCEL"): number | null {
  const z = table.zoneLabels.indexOf(zone);
  if (z < 0) return null;
  if (shipType === "ENVELOPE") return table.envelope?.usd[z] ?? null;
  const key = kg.toFixed(1);
  if (shipType === "DOCUMENT" && table.documents?.[key]) return table.documents[key][z] ?? null;
  const rows = table.parcels;
  const top = Math.max(...Object.keys(rows).map(Number));
  if (kg <= top) return rows[key]?.[z] ?? null;
  const base = rows[top.toFixed(1)]?.[z];
  const over = table.adders.filter((a) => a.fromKg > top).sort((a, b) => a.fromKg - b.fromKg);
  if (base == null || !over.length) return null;
  let price = base, from = top;
  for (const a of over) {
    const until = Math.min(kg, a.toKg);
    if (until > from) { price += ((until - from) / a.stepKg) * a.usdPerStep[z]; from = until; }
  }
  return r2(price);
}

// ---------- what one rate card says about itself ----------
const tableOf = (t: DhlTariff, account: string, product: DhlProduct): DhlRateTable | undefined => t.accounts[account]?.products[product];
export const dhlCurrency = (table: DhlRateTable | undefined): DhlCurrency => table?.currency ?? "USD";
/** The rate card's own terms; before 2027 they were written once per account. */
const termsOf = (t: DhlTariff, account: string, product: DhlProduct): AccountTerms => tableOf(t, account, product)?.accountSurcharges ?? t.accounts[account]?.accountSurcharges ?? {};
/** The contract discount already inside a table (information only: it is never applied again). */
export const dhlDiscount = (t: DhlTariff, account: string, product: DhlProduct): number | null =>
  tableOf(t, account, product)?.discountPercent ?? Object.values(t.accounts[account]?.discountPercentAlreadyApplied ?? {})[0] ?? null;
/** DHL's published list a product pays from: the peso list inside Colombia, the dollar list everywhere else. */
const listOf = (t: DhlTariff, cur: DhlCurrency): DhlPublished[] => (cur === "COP" ? t.publishedSurchargesCop ?? [] : t.publishedSurchargesUsd);
/** Option ids are positions in the list: `p12` in the dollar list, `c3` in the peso list. */
const idPrefix = (cur: DhlCurrency) => (cur === "COP" ? "c" : "p");

// ---------- optional surcharges ----------
export type DhlOption = {
  id: string; group: string; name: string; description: string; netCharge: string; type: Calc["type"] | "perKg";
  /** What the row asks for besides the tick. */
  needs: "none" | "pieces" | "units" | "lines" | "days" | "amount" | "dutiesUsd" | "declaredUsd";
  exempt: boolean; fuelDefault: boolean;
  /** Shown in plain sight (highlightedSurcharges). */
  key: boolean;
  /** What DHL has published for next year, when it has. */
  next: string | null;
};

// ---------- the surcharges in force on a date ----------
const dayAfter = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
/** The date the amounts are worked out for: the quote's date, or the first day after the rate cards when estimating. */
export const dhlEffectiveDate = (t: DhlTariff, date: string, incPct: number) => incPct > 0 && date <= t.meta.validTo ? dayAfter(t.meta.validTo) : date;
const scale = (x: number, f: number) => r2(x * f);
function scaleCalc(c: Calc, f: number): Calc {
  switch (c.type) {
    case "perShipment": case "perPiece": case "per100Flyers": case "perReport": return { ...c, usd: scale(c.usd, f) };
    case "perKgWithMin": return { ...c, usdPerKg: scale(c.usdPerKg, f), minUsd: scale(c.minUsd, f) };
    case "percentWithMin": return { ...c, minUsd: scale(c.minUsd, f) };
    case "greaterOfFixedOrPercentOfValue": return { ...c, fixedUsd: scale(c.fixedUsd, f) };
    case "perLineAfter": return { ...c, usdPerLine: scale(c.usdPerLine, f) };
    case "perDayAfterFreeDays": return { ...c, usdPerShipmentPerDay: scale(c.usdPerShipmentPerDay, f), usdPerKgPerDay: scale(c.usdPerKgPerDay, f) };
    case "perKgByRegion": return { ...c, usdPerKg: Object.fromEntries(Object.entries(c.usdPerKg).map(([o, row]) => [o, Object.fromEntries(Object.entries(row).map(([d, v]) => [d, scale(v, f)]))])) };
    default: return c;
  }
}
/** DHL's published list as it stands on `eff`, same order and length as the file's (the option ids are positions).
 *  A surcharge with a revision in force takes DHL's newer value; when estimating, every other one takes this year's
 *  value plus the increase (owner, 2026-12-03: the page of 2027 surcharges, all about 7.7 % over 2026). */
export function dhlSurcharges(t: DhlTariff, eff: string, incPct: number, cur: DhlCurrency = "USD"): (DhlPublished & { basis?: DhlBasis })[] {
  // DHL's public page is in dollars: the revisions never touch the peso list.
  const revs = cur === "COP" ? [] : (t.surchargeRevisions ?? []).filter((r) => r.validFrom <= eff).sort((a, b) => a.validFrom.localeCompare(b.validFrom));
  const f = incPct > 0 ? 1 + incPct / 100 : 1;
  return listOf(t, cur).map((p) => {
    let hit: { netCharge?: string; calc: Calc } | undefined;
    for (const r of revs) hit = r.items.find((x) => x.name === p.name) ?? hit;
    if (hit) return { ...p, netCharge: hit.netCharge ?? p.netCharge, calc: hit.calc, basis: "PUBLISHED" as const };
    return f > 1 && p.calc.type !== "manual" ? { ...p, calc: scaleCalc(p.calc, f), basis: "ESTIMATED" as const } : p;
  });
}
/** Per-piece amount of the three automatic surcharges for one rate card, in its currency. The card's own amount
 *  wins over the list; when estimating it takes the increase (a contract amount has no published value for next year). */
export function dhlAutoUsd(t: DhlTariff, account: string, eff: string, incPct: number, product?: DhlProduct): Record<DhlAuto, { usd: number | null; exempt: boolean; basis?: DhlBasis }> {
  const terms = product ? termsOf(t, account, product) : t.accounts[account]?.accountSurcharges ?? {};
  const pub = dhlSurcharges(t, eff, incPct, product ? dhlCurrency(tableOf(t, account, product)) : "USD");
  const names = dhlNames(t);
  const f = incPct > 0 ? 1 + incPct / 100 : 1;
  const one = (name: string, own: number | undefined, exempt: boolean) => {
    if (own != null) return { usd: scale(own, f), exempt, basis: f > 1 ? "ESTIMATED" as const : undefined };
    const p = pub.find((x) => x.name === name);
    return { usd: p?.calc.type === "perPiece" ? p.calc.usd : null, exempt, basis: p?.basis };
  };
  return {
    oversize: one(names.oversize, terms.oversizePiece?.usdPerPiece, false),
    overweight: one(names.overweight, terms.overweightPiece?.usdPerPiece, !!terms.overweightPiece?.exempt),
    nonConveyable: one(names.nonConveyable, undefined, false),
  };
}
const NEEDS: Record<string, DhlOption["needs"]> = {
  perShipment: "none", perKgWithMin: "none", perKg: "none", perKgByRegion: "none", perPiece: "pieces", per100Flyers: "units", perReport: "units",
  perLineAfter: "lines", perDayAfterFreeDays: "days", manual: "amount", percentWithMin: "dutiesUsd", greaterOfFixedOrPercentOfValue: "declaredUsd",
};
/** Surcharges of the published list the calculator works out by itself (from the pieces, or as the fuel %). */
const notOptional = (t: DhlTariff): string[] => { const n = dhlNames(t); return [n.oversize, n.overweight, n.nonConveyable, n.fuel]; };

/** Account terms always win over the published list. */
function exemptFor(p: DhlPublished, terms: AccountTerms, goGreen: string): boolean {
  if (p.calc.type === "greaterOfFixedOrPercentOfValue") return !!terms.shipmentValueProtection?.exempt;
  if (p.name === goGreen) return !!terms.goGreenPlus?.exempt;
  return false;
}

/** The checklist of optional services and surcharges for one rate card, in the order of DHL's list. Without a
 *  product: the account's dollar list (every product of 2026). */
export function dhlOptions(t: DhlTariff, account: string, product?: DhlProduct): DhlOption[] {
  const terms = product ? termsOf(t, account, product) : t.accounts[account]?.accountSurcharges ?? {};
  const cur = product ? dhlCurrency(tableOf(t, account, product)) : "USD";
  const names = dhlNames(t), auto = notOptional(t), pre = idPrefix(cur);
  const next = dhlSurcharges(t, dayAfter(t.meta.validTo), 0, cur);
  const fuelDefault = (name: string) => fuelAppliesTo(name, {}, t.renamedFrom);
  const out: DhlOption[] = listOf(t, cur).flatMap((p, i) => auto.includes(p.name) ? [] : [{
    id: `${pre}${i}`, group: p.group, name: p.name, description: p.description ?? "", netCharge: p.netCharge ?? "", type: p.calc.type,
    needs: NEEDS[p.calc.type] ?? "amount", exempt: exemptFor(p, terms, names.goGreen), fuelDefault: fuelDefault(p.name),
    key: !!t.highlightedSurcharges?.includes(p.name), next: next[i].basis === "PUBLISHED" ? next[i].netCharge ?? null : null,
  }]);
  const reduced = terms.goGreenPlusCarbonReduced?.usdPerKg;
  if (reduced != null) out.push({ id: "a:goGreenReduced", group: "SERVICIOS", name: names.goGreenReduced, description: "", netCharge: `${reduced.toFixed(2)} USD por kg`, type: "perKg", needs: "none", exempt: false, fuelDefault: false, key: false, next: null });
  return out;
}

function optionAmount(p: DhlPublished, n: number | null, c: { kg: number; pieces: number; dutiesUsd: number; declaredUsd: number; origin: string; dest: string }): { amount: number; detail: string } {
  const k = p.calc, f = (x: number) => x.toFixed(2);
  const count = (dflt: number) => (n != null && n >= 0 ? n : dflt);
  switch (k.type) {
    case "perShipment": return { amount: r2(k.usd), detail: "" };
    case "perPiece": { const q = count(c.pieces); return { amount: r2(k.usd * q), detail: `${q} × ${f(k.usd)}` }; }
    case "per100Flyers": case "perReport": { const q = count(1); return { amount: r2(k.usd * q), detail: `${q} × ${f(k.usd)}` }; }
    case "perKgWithMin": { const v = r2(k.usdPerKg * c.kg); return { amount: Math.max(v, k.minUsd), detail: `${c.kg} kg × ${f(k.usdPerKg)} = ${f(v)} · min ${f(k.minUsd)}` }; }
    case "percentWithMin": { const v = r2((k.percent / 100) * c.dutiesUsd); return { amount: Math.max(v, k.minUsd), detail: `${k.percent} % × ${f(c.dutiesUsd)} = ${f(v)} · min ${f(k.minUsd)}` }; }
    case "greaterOfFixedOrPercentOfValue": { const v = r2((k.percent / 100) * c.declaredUsd); return { amount: Math.max(v, k.fixedUsd), detail: `${k.percent} % × ${f(c.declaredUsd)} = ${f(v)} · min ${f(k.fixedUsd)}` }; }
    case "perLineAfter": { const q = Math.max(0, count(0) - k.freeLines); return { amount: r2(k.usdPerLine * q), detail: `${q} × ${f(k.usdPerLine)}` }; }
    case "perDayAfterFreeDays": { const q = Math.max(0, count(0) - k.freeDays); const day = r2(k.usdPerShipmentPerDay + k.usdPerKgPerDay * c.kg); return { amount: r2(day * q), detail: `${q} × (${f(k.usdPerShipmentPerDay)} + ${f(k.usdPerKgPerDay)} × ${c.kg} kg)` }; }
    case "perKgByRegion": {
      const from = k.regionOf[c.origin], to = k.regionOf[c.dest], rate = from && to ? k.usdPerKg[from]?.[to] : undefined;
      return rate == null ? { amount: 0, detail: "—" } : { amount: r2(rate * c.kg), detail: `${from} → ${to}: ${c.kg} kg × ${f(rate)}` };
    }
    default: return { amount: r2(Math.max(0, n ?? 0)), detail: "" };
  }
}

// ---------- customs agency in Colombia ----------
/** The discount level the customs charges are taken at: the one in the settings when this year's tariff has it;
 *  otherwise the one already inside the tariff (2027: DHL sent a single tariff, with our 30 %). */
export function dhlCustomsTier(t: DhlTariff, tier: number): number {
  const tiers = Object.keys(t.customsColombia.agenciamientoDiscountTiers);
  if (tiers.includes(String(tier))) return tier;
  return t.customsColombia.discountPercentAlreadyApplied ?? (tiers.length === 1 ? Number(tiers[0]) : 0);
}
/** ASSUMPTION 4. The discount tier of the customs tariff changes only the agenciamiento and DHL24 values (the only
 *  two that differ between the tariff's discount tabs); every other customs charge is the same at any tier. */
export function tierValues(t: DhlTariff, tier: number): { agenciamiento: number; dhl24: number } {
  const item = (k: string) => t.customsColombia.import.find((x) => x.key === k)?.cop ?? 0;
  const row = t.customsColombia.agenciamientoDiscountTiers[String(dhlCustomsTier(t, tier))];
  return { agenciamiento: row?.agenciamientoDepositoCop ?? item("agenciamientoDeposito"), dhl24: row?.dhl24DescargueDirectoCop ?? item("dhl24DescargueDirecto") };
}

/** ASSUMPTION 3. Storage is charged on the CHARGEABLE weight of the shipment, from the day after the free days, and
 *  not at all with DHL24 descargue directo (the goods do not enter the warehouse) unless the person says the direct
 *  unloading could not be done. */
export function bodegajeCop(item: CustomsItem | undefined, c: { kg: number; days: number; dhl24: boolean; chargeAnyway: boolean }): { amount: number; days: number } {
  if (!item || (c.dhl24 && !c.chargeAnyway)) return { amount: 0, days: 0 };
  const days = Math.max(0, c.days - ((item.chargedFromDay ?? 4) - 1));
  return { amount: r2(((item.copPerDay ?? 0) + (item.copPerKgPerDay ?? 0) * c.kg) * days), days };
}

function customsOf(t: DhlTariff, product: DhlProduct, c: DhlCustomsIn, kg: number): NonNullable<Extract<DhlResult, { ok: true }>["customs"]> | null {
  if (!c.on || product === "THIRD_COUNTRY" || product === "DOMESTIC") return null;
  const lines: DhlCustomsLine[] = [];
  if (product === "EXPORT") {
    for (const it of t.customsColombia.export) if (c.exportItems.includes(it.key)) lines.push({ key: it.key, name: it.name, detail: "", amount: r2(it.usd ?? 0) });
    const subtotal = sum(lines.map((l) => l.amount));
    const iva = r2((subtotal * c.ivaPct) / 100);
    return { currency: "USD", lines, subtotal, ivaPct: c.ivaPct, iva, total: r2(subtotal + iva), trm: null, subtotalUsd: subtotal };
  }
  const item = (k: string) => t.customsColombia.import.find((x) => x.key === k);
  const tv = tierValues(t, c.tier);
  const tier = dhlCustomsTier(t, c.tier);
  const tierTxt = tier > 0 ? `−${tier} %` : "";
  lines.push({ key: "agenciamientoDeposito", name: item("agenciamientoDeposito")?.name ?? "AGENCIAMIENTO", detail: tierTxt, amount: tv.agenciamiento });
  if (c.dhl24) lines.push({ key: "dhl24DescargueDirecto", name: item("dhl24DescargueDirecto")?.name ?? "DHL24", detail: tierTxt, amount: tv.dhl24 });
  if (c.onlineProcess) lines.push({ key: "procesoEnLinea", name: item("procesoEnLinea")?.name ?? "PROCESO EN LINEA", detail: "", amount: 0 });
  else {
    const base = item("reconocimientoBase"), per = item("reconocimientoPorLinea");
    if (base) lines.push({ key: "reconocimientoBase", name: base.name, detail: "", amount: r2(base.cop ?? 0) });
    const extra = Math.max(0, Math.floor(c.lines) - (per?.freeLines ?? 5));
    if (per && extra > 0) lines.push({ key: "reconocimientoPorLinea", name: per.name, detail: `${extra} × ${per.cop}`, amount: r2((per.cop ?? 0) * extra) });
  }
  const op = item("operacionAduanera");
  if (op && c.dutiesTaxesCop > 0) {
    const v = r2(((op.percentOfDutiesAndTaxes ?? 0) / 100) * c.dutiesTaxesCop);
    lines.push({ key: "operacionAduanera", name: op.name, detail: `${op.percentOfDutiesAndTaxes} % × ${c.dutiesTaxesCop} = ${v} · min ${op.minCop}`, amount: Math.max(v, op.minCop ?? 0) });
  }
  const bod = bodegajeCop(item("bodegaje"), { kg, days: c.days, dhl24: c.dhl24, chargeAnyway: c.bodegajeWithDhl24 });
  if (bod.amount > 0) { const it = item("bodegaje")!; lines.push({ key: "bodegaje", name: it.name, detail: `${bod.days} × (${it.copPerDay} + ${it.copPerKgPerDay} × ${kg} kg)`, amount: bod.amount }); }
  if (c.parciales) { const it = item("parciales"); if (it) lines.push({ key: "parciales", name: it.name, detail: "", amount: r2(it.cop ?? 0) }); }
  const subtotal = sum(lines.map((l) => l.amount));
  const iva = r2((subtotal * c.ivaPct) / 100);
  const trm = c.trm != null && c.trm > 0 ? c.trm : null;
  return { currency: "COP", lines, subtotal, ivaPct: c.ivaPct, iva, total: r2(subtotal + iva), trm, subtotalUsd: trm ? r2(subtotal / trm) : null };
}

// ---------- the calculation ----------
export function dhlCalc(t: DhlTariff, i: DhlInput): DhlResult {
  const errors: DhlError[] = [];
  const origin = up(i.origin), dest = up(i.dest);
  const product = dhlProduct(origin, dest);
  if (!product) return { ok: false, errors: [{ code: origin && dest ? "DOMESTIC" : "COUNTRY", a: origin ? dest : origin }] };
  const domestic = product === "DOMESTIC";
  // Inside Colombia there is a rate card from 2027 on: an older year's file has none.
  if (domestic && (!t.zones.domestic || !dhlAccountsFor(t, product).length)) return { ok: false, errors: [{ code: "NO_DOMESTIC", a: t.meta.validFrom.slice(0, 4) }] };
  if (domestic) { for (const a of [i.originArea, i.destArea]) if (!t.zones.domestic!.areas[up(a ?? "")]) errors.push({ code: "AREA" }); }
  else {
    const zoneTable = product === "THIRD_COUNTRY" ? t.zones.thirdCountry.countries : t.zones.tdi.countries;
    for (const c of product === "EXPORT" ? [dest] : product === "IMPORT" ? [origin] : [origin, dest]) if (!zoneTable[c]) errors.push({ code: "COUNTRY", a: c });
  }
  const table = tableOf(t, i.account, product);
  if (!table) errors.push({ code: "ACCOUNT", a: i.account });
  const pieces = i.pieces.filter((p) => p.qty >= 1 && p.kg > 0);
  if (!pieces.length) errors.push({ code: "PIECES" });
  // A table in pesos reaches the sheet in dollars: without the TRM there is nothing to hand over.
  const cur = dhlCurrency(table);
  const trm = cur === "COP" ? (i.trm != null && i.trm > 0 ? i.trm : i.customs.trm != null && i.customs.trm > 0 ? i.customs.trm : null) : null;
  if (table && cur === "COP" && trm == null) errors.push({ code: "TRM" });
  if (errors.length || !table) return { ok: false, errors: errors.filter((e, k) => errors.findIndex((x) => x.code === e.code && x.a === e.a) === k) };

  const zone = dhlZone(t, product, origin, dest, i.miami, { from: i.originArea, to: i.destArea });
  if (!zone || !table.zoneLabels.includes(zone)) return { ok: false, errors: [{ code: "NO_ROUTE" }] };

  const lim = t.limits;
  const halfTo = table.halfKgStepsUpToKg ?? DHL_HALF_KG_UP_TO;
  const out: DhlPieceOut[] = pieces.map((p) => { const w = pieceChargeKg(p, lim.volumetricDivisorCm3PerKg, halfTo); return { ...p, ...w, ...pieceFlags(p, w.volKg, lim) }; });
  const pieceCount = out.reduce((a, p) => a + p.qty, 0);
  const actualKg = out.reduce((a, p) => a + p.kg * p.qty, 0), volumetricKg = out.reduce((a, p) => a + p.volKg * p.qty, 0);
  const sumKg = out.reduce((a, p) => a + p.chargeKg * p.qty, 0);
  const kg = roundChargeable(sumKg, halfTo);

  // DHL Express does not take it at all.
  if (kg > lim.maxShipmentKg) errors.push({ code: "MAX_SHIPMENT", a: String(lim.maxShipmentKg) });
  if (out.some((p) => p.kg > lim.maxPieceKg)) errors.push({ code: "MAX_PIECE", a: String(lim.maxPieceKg) });
  if (out.some((p) => Math.max(p.l, p.w, p.h) > lim.maxPieceLengthCm)) errors.push({ code: "MAX_LENGTH", a: String(lim.maxPieceLengthCm) });
  const names = dhlNames(t), auto0 = notOptional(t);
  const inc = i.increasePct > 0 ? i.increasePct : 0;
  const eff = dhlEffectiveDate(t, i.date, inc);
  const pub = dhlSurcharges(t, eff, inc, cur);
  const idRe = new RegExp(`^${idPrefix(cur)}(\\d+)$`);
  const picked = i.options.flatMap((o) => { const m = idRe.exec(o.id); const p = m ? pub[Number(m[1])] : undefined; return p && !auto0.includes(p.name) ? [{ id: o.id, p, n: o.n }] : []; });
  if (picked.some((x) => x.p.name === names.saturday) && (kg > lim.saturdayDelivery.maxShipmentKg || out.some((p) => p.kg > lim.saturdayDelivery.maxPieceKg))) errors.push({ code: "SATURDAY", a: `${lim.saturdayDelivery.maxShipmentKg}/${lim.saturdayDelivery.maxPieceKg}` });
  let shipType: DhlShipType = i.shipType;
  const notes: DhlNote[] = [];
  if (shipType === "ENVELOPE" && (!table.envelope || out.reduce((a, p) => a + (p.rawKg ?? p.chargeKg) * p.qty, 0) > table.envelope.maxKg + 1e-9)) errors.push({ code: "ENVELOPE", a: String(table.envelope?.maxKg ?? "") });
  if (shipType === "DOCUMENT" && !table.documents?.[kg.toFixed(1)]) { shipType = "PARCEL"; if (table.documents) notes.push("DOCS_AS_PARCEL"); }
  if (errors.length) return { ok: false, errors };

  const freight = dhlFreight(table, zone, kg, shipType);
  if (freight == null) return { ok: false, errors: [{ code: "NO_RATE" }] };

  const terms = termsOf(t, i.account, product);
  const fa = (name: string) => fuelAppliesTo(name, i.fuelApplies, t.renamedFrom);
  const est: DhlBasis | undefined = inc ? "ESTIMATED" : undefined;
  const lines: DhlLine[] = [{ key: "freight", kind: "FREIGHT", name: table.name, detail: `${kg} kg · ${zone}${inc ? ` · ${r2(freight).toFixed(2)} + ${inc} %` : ""}`, amount: r2(freight * (1 + inc / 100)), fuel: true, basis: est }];
  const prem = i.premium ? table.premium[i.premium] : undefined;
  if (prem != null) lines.push({ key: "premium", kind: "PREMIUM", name: i.premium, detail: inc ? `${r2(prem).toFixed(2)} + ${inc} %` : "", amount: r2(prem * (1 + inc / 100)), fuel: true, basis: est });

  // Automatic, from the pieces. Account terms win over the published list.
  const n = (f: (p: DhlPieceOut) => boolean) => out.reduce((a, p) => a + (f(p) ? p.qty : 0), 0);
  const au = dhlAutoUsd(t, i.account, eff, inc, product);
  const auto: { k: DhlAuto; name: string; count: number; usd: number | null; exempt: boolean; basis?: DhlBasis }[] = [
    { k: "oversize", name: names.oversize, count: n((p) => p.oversize), ...au.oversize },
    { k: "overweight", name: names.overweight, count: n((p) => p.overweight), ...au.overweight },
    { k: "nonConveyable", name: names.nonConveyable, count: n((p) => p.nonConveyable), ...au.nonConveyable },
  ];
  for (const a of auto) {
    if (!a.count) continue;
    if (a.exempt) { notes.push("OVERWEIGHT_EXEMPT"); lines.push({ key: a.k, kind: "AUTO", name: a.name, detail: `${a.count} × 0.00`, amount: 0, fuel: false, exempt: true }); continue; }
    if (a.usd == null || i.autoOff.includes(a.k)) continue;
    lines.push({ key: a.k, kind: "AUTO", name: a.name, detail: `${a.count} × ${a.usd.toFixed(2)}`, amount: r2(a.usd * a.count), fuel: fa(a.name), basis: a.basis });
  }

  // Optional, ticked by the person. What is typed in dollars (the value of the goods, the duties) goes to the
  // table's currency first.
  const local = (usd: number) => (cur === "COP" ? r2(usd * (trm ?? 0)) : usd);
  const ctx = { kg, pieces: pieceCount, dutiesUsd: local(Math.max(0, i.dutiesTaxesUsd)), declaredUsd: local(Math.max(0, i.declaredValueUsd)), origin, dest };
  for (const x of picked) {
    if (exemptFor(x.p, terms, names.goGreen)) { lines.push({ key: x.id, kind: "OPTION", name: x.p.name, detail: "", amount: 0, fuel: false, exempt: true }); continue; }
    const a = optionAmount(x.p, x.n, ctx);
    lines.push({ key: x.id, kind: "OPTION", name: x.p.name, detail: a.detail, amount: a.amount, fuel: fa(x.p.name), basis: x.p.basis });
  }
  // The account's own GoGreen agreement is in dollars per kilo, whatever the table's currency.
  const reduced0 = terms.goGreenPlusCarbonReduced?.usdPerKg;
  const reduced = reduced0 == null ? null : r2(reduced0 * (1 + inc / 100));
  if (reduced != null && i.options.some((o) => o.id === "a:goGreenReduced")) lines.push({ key: "a:goGreenReduced", kind: "OPTION", name: names.goGreenReduced, detail: `${kg} kg × ${reduced.toFixed(2)}${cur === "COP" ? ` USD × ${trm}` : ""}`, amount: local(r2(reduced * kg)), fuel: fa(names.goGreenReduced), basis: est });

  // ASSUMPTION 6: no demand surcharge inside Colombia (DHL publishes it for international lanes, in dollars).
  if (!domestic) {
    if ((i.demandUsd ?? 0) > 0) lines.push({ key: "demand", kind: "DEMAND", name: names.demand, detail: "", amount: r2(i.demandUsd ?? 0), fuel: fa(names.demand) });
    else if (i.demandUsdKg > 0) lines.push({ key: "demand", kind: "DEMAND", name: names.demand, detail: `${kg} kg × ${i.demandUsdKg.toFixed(2)}`, amount: r2(i.demandUsdKg * kg), fuel: fa(names.demand) });
  }

  const fuelBase = sum(lines.filter((l) => l.fuel).map((l) => l.amount));
  const fuelPct = i.fuelPct != null && i.fuelPct >= 0 ? i.fuelPct : null;
  if (fuelPct == null) notes.push("NO_FUEL");
  else lines.push({ key: "fuel", kind: "FUEL", name: names.fuel, detail: `${fuelPct} % × ${fuelBase.toFixed(2)}`, amount: r2((fuelPct / 100) * fuelBase), fuel: false });
  const transportLocal = sum(lines.map((l) => l.amount));
  const transportUsd = cur === "COP" ? r2(transportLocal / (trm ?? 1)) : transportLocal;

  const customs = customsOf(t, product, i.customs, kg);
  if (customs && customs.subtotalUsd == null) notes.push("NO_TRM");
  if (inc) notes.push("ESTIMATED_INCREASE");
  else if (i.date < t.meta.validFrom || i.date > t.meta.validTo) notes.push("OUT_OF_VALIDITY");

  return {
    ok: true, product, account: i.account, discountPct: dhlDiscount(t, i.account, product), zone, shipType,
    pieces: out.map((p) => ({ ...p, volKg: Math.round(p.volKg * 1000) / 1000, chargeKg: Math.round(p.chargeKg * 1000) / 1000 })),
    pieceCount, actualKg: Math.round(actualKg * 1000) / 1000, volumetricKg: Math.round(volumetricKg * 1000) / 1000, sumKg: Math.round(sumKg * 1000) / 1000, chargeableKg: kg,
    tableFreight: r2(freight), increasePct: inc,
    currency: cur, lines, fuelPct, fuelBase, transportLocal, trm, transportUsd, customs,
    grandUsd: r2(transportUsd + (customs?.subtotalUsd ?? 0)),
    notes: [...new Set(notes)], validFrom: t.meta.validFrom, validTo: t.meta.validTo,
  };
}
