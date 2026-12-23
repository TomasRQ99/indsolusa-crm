import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { db } from "./db";
import { trmFor } from "./fx";
import { COUNTRIES } from "./customer-fields";
import { dutyValues } from "./duty-check";
import { calcWhere } from "./quote-options-db";
import { DHL_HALF_KG_UP_TO, DHL_HOME, dhlAutoUsd, dhlCurrency, dhlCustomsTier, dhlDiscount, dhlEffectiveDate, dhlNames, dhlOptions, fuelAppliesTo, type DhlCurrency, type DhlInput, type DhlNameKey, type DhlOption, type DhlProduct, type DhlResult, type DhlTariff } from "./dhl-calc";

// Server side of the DHL calculator (lib/dhl-calc.ts has the rules): the rate cards, the settings and the saved
// calculations. The rate cards are read here and never sent to the browser: the block on the sheet only receives
// what it needs to draw its boxes (countries, the checklist of surcharges, the limits).
//
// THE RATE CARDS, ONE FILE PER YEAR in prisma/data: dhl-tarifas.json (2026) and dhl-tarifas-<year>.json after it.
// When DHL sends a new year's cards (each December): `node scripts/dhl-rate-cards.mjs <folder> <year>` writes that
// year's file from DHL's Excel files. No code changes: a quote takes the file in force on the day the shipment
// leaves, so in December the team quotes this year's shipments and next year's side by side.

let cache: DhlTariff[] | null = null;
/** Every year's rate file, oldest first. */
export function dhlTariffs(): DhlTariff[] {
  if (!cache) {
    const dir = path.join(process.cwd(), "prisma", "data");
    cache = readdirSync(dir).filter((f) => /^dhl-tarifas(-\d{4})?\.json$/.test(f))
      .map((f) => JSON.parse(readFileSync(path.join(dir, f), "utf8")) as DhlTariff)
      .sort((a, b) => a.meta.validFrom.localeCompare(b.meta.validFrom));
    if (!cache.length) throw new Error("No DHL rate file in prisma/data");
  }
  return cache;
}
/** The rate cards for a day. `exact`: DHL's cards of that day are loaded. Otherwise it is the last file before the
 *  day (its prices are then out of date, or estimated with the yearly increase), or the first one there is. */
export function dhlTariffFor(date: string): { t: DhlTariff; exact: boolean } {
  const all = dhlTariffs();
  const hit = all.find((t) => date >= t.meta.validFrom && date <= t.meta.validTo);
  if (hit) return { t: hit, exact: true };
  return { t: [...all].reverse().find((t) => t.meta.validFrom <= date) ?? all[0], exact: false };
}
const latest = () => { const all = dhlTariffs(); return all[all.length - 1]; };
const yearOf = (date: string) => Number(date.slice(0, 4));

// ---------- settings (MarketSetting "dhlCalc", versioned like the other company settings) ----------
export const DHL_SETTINGS_KEY = "dhlCalc";
export type DhlSettings = {
  /** Account offered first for imports (there are two). */
  importAccount: string;
  /** Discount tier of the customs agency tariff, 0–45 (2026). A year whose tariff comes with the discount inside
   *  (2027: 30 %) does not use it. */
  tier: number;
  /** IVA % on the customs agency subtotal. */
  ivaPct: number;
  /** Estimated increase of the rates for a year DHL has not sent the rate cards of, %, and the year it is for
   *  (owner, 2026-12-03: "in 2027 the prices will increase 7,70 %"). Used only for that year, and only until its
   *  rate cards are loaded. 0 = no estimate. */
  nextYearPct: number; nextYearFor: number;
  /** Last values typed, offered again next time. */
  fuelPct: number | null; demandUsdKg: number; trm: number | null;
  /** Surcharge name → the fuel % applies to it (only the ones changed from the default). */
  fuelApplies: Record<string, boolean>;
};
/** IVA: Colombia's general rate, as a starting value (the tariff only says "no incluyen IVA"). */
const DEFAULT_IVA_PCT = 19;
/** The increase the owner announced for 2027, the year it was kept for before the settings stored a year. */
const DEFAULT_NEXT_YEAR_PCT = 7.7, DEFAULT_NEXT_YEAR_FOR = 2027;

/** JSON with the keys in order: the database hands a stored object back with its keys rearranged. */
export const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as object).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

const num = (v: unknown, min: number, max: number): number | null => { const x = typeof v === "string" ? Number(v.replace(",", ".")) : Number(v); return v != null && v !== "" && Number.isFinite(x) && x >= min && x <= max ? x : null; };

export function cleanDhlSettings(v: Partial<Record<keyof DhlSettings, unknown>>, all: DhlTariff[]): DhlSettings {
  const accounts = [...new Set(all.flatMap((t) => Object.keys(t.accounts).filter((a) => !!t.accounts[a].products.IMPORT)))];
  const tiers = [...new Set(all.flatMap((t) => Object.keys(t.customsColombia.agenciamientoDiscountTiers).map(Number)))];
  const flags = v.fuelApplies && typeof v.fuelApplies === "object" ? Object.entries(v.fuelApplies as Record<string, unknown>).filter(([k, x]) => typeof x === "boolean" && k.length <= 120).slice(0, 200) : [];
  const forYear = num(v.nextYearFor, 2000, 2200);
  return {
    importAccount: accounts.includes(String(v.importAccount)) ? String(v.importAccount) : accounts[0] ?? "",
    tier: tiers.includes(Number(v.tier)) ? Number(v.tier) : 0,
    ivaPct: num(v.ivaPct, 0, 100) ?? DEFAULT_IVA_PCT,
    nextYearPct: num(v.nextYearPct, 0, 100) ?? DEFAULT_NEXT_YEAR_PCT, nextYearFor: forYear != null ? Math.round(forYear) : DEFAULT_NEXT_YEAR_FOR,
    fuelPct: num(v.fuelPct, 0, 200), demandUsdKg: num(v.demandUsdKg, 0, 1000) ?? 0, trm: num(v.trm, 500, 20000),
    fuelApplies: Object.fromEntries(flags) as Record<string, boolean>,
  };
}
/** The estimated increase for a year: the % in the settings when it was written for that year, else none. */
export const dhlEstimateFor = (s: Pick<DhlSettings, "nextYearPct" | "nextYearFor">, year: number) => (s.nextYearFor === year && s.nextYearPct > 0 ? s.nextYearPct : 0);
/** The year an estimate can be set for: the one after the last rate cards. */
export const dhlEstimateYear = () => yearOf(latest().meta.validTo) + 1;

export async function getDhlSettings(): Promise<{ settings: DhlSettings; version: number; by: string | null; at: Date | null }> {
  const s = await db.marketSetting.findFirst({ where: { key: DHL_SETTINGS_KEY }, orderBy: { version: "desc" } });
  return { settings: cleanDhlSettings((s?.value ?? {}) as Partial<DhlSettings>, dhlTariffs()), version: s?.version ?? 0, by: s?.updatedByName ?? null, at: s?.createdAt ?? null };
}

/** Writes a new version only when something really changed. */
export async function saveDhlSettings(patch: Partial<DhlSettings>, byName: string, reason: string): Promise<DhlSettings> {
  const cur = await getDhlSettings();
  const given = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
  const next = cleanDhlSettings({ ...cur.settings, ...given }, dhlTariffs());
  if (cur.version > 0 && stable(next) === stable(cur.settings)) return next;
  await db.marketSetting.create({ data: { key: DHL_SETTINGS_KEY, version: cur.version + 1, value: next as object, updatedByName: byName, reason } });
  return next;
}

// ---------- the rate cards a calculation uses ----------
/** Today in Bogotá, yyyy-mm-dd. */
export const dhlToday = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
/** The day the rates are taken for: today, or the first day of next year when the shipment leaves then. */
export const dhlShipDate = (today: string, nextYear: boolean) => (nextYear ? `${yearOf(today) + 1}-01-01` : today);
/** The rate cards and the estimated increase for a shipment leaving on `date`: no increase when DHL's cards of that
 *  day are loaded; otherwise the last cards plus the increase kept in the settings for that year. */
export function dhlRatesFor(date: string, s: Pick<DhlSettings, "nextYearPct" | "nextYearFor">): { t: DhlTariff; exact: boolean; increasePct: number } {
  const { t, exact } = dhlTariffFor(date);
  return { t, exact, increasePct: exact || date < t.meta.validFrom ? 0 : dhlEstimateFor(s, yearOf(date)) };
}

// ---------- what the block on the sheet receives ----------
export type DhlSaved = { id: string; input: DhlInput; result: Extract<DhlResult, { ok: true }>; at: string; userName: string; applied: { transport: string | null; customs: string | null } | null; appliedAt: string | null; appliedBy: string | null };
/** One rate card of an account, as the screen needs it. Amounts are in the card's currency. */
export type DhlProductView = {
  name: string; currency: DhlCurrency; discountPct: number | null;
  /** Weights go up to the next half kilo until here; above, to the next kilo. */
  halfTo: number;
  premium: string[]; envelopeMaxKg: number | null; documentsMaxKg: number | null;
  /** Automatic surcharges, per piece: null = this card does not pay it. */
  auto: { oversize: number | null; overweight: number | null; nonConveyable: number | null };
  options: Omit<DhlOption, "description">[];
};
export type DhlAccountView = { account: string; products: Partial<Record<DhlProduct, DhlProductView>> };
/** The rate cards of one year, as the screen needs them. */
export type DhlYearView = {
  year: number; validFrom: string; validTo: string;
  /** DHL's rate cards of this year are loaded. False: the cards are the last year's, out of date or estimated. */
  exact: boolean;
  /** The estimated increase applied over the cards (0 = none). */
  increasePct: number;
  countries: { code: string; es: string; en: string }[];
  /** Countries whose zone depends on the service area (the USA: Miami area). */
  split: string[];
  /** DHL's service areas inside Colombia. Empty: this year has no rate card for shipments inside Colombia. */
  areas: { code: string; name: string }[];
  limits: DhlTariff["limits"];
  names: Record<DhlNameKey, string>;
  /** Surcharges DHL renamed for this year: the name now → the name before. */
  renamedFrom: Record<string, string>;
  accounts: DhlAccountView[];
  /** The customs discount levels of this year's tariff, and the one in use (fixed when there is only one). */
  tiers: number[]; customsTier: number;
  exportItems: { key: string; name: string; usd: number }[];
};
export type DhlBlock = {
  /** The rate cards for a shipment leaving today, and for one leaving next year (null: nothing to quote it with). */
  now: DhlYearView; next: DhlYearView | null;
  /** Every surcharge the fuel flag can be set for, with today's value. */
  fuelFlags: { name: string; on: boolean }[];
  settings: DhlSettings; settingsBy: string | null; settingsAt: string | null;
  /** The year the settings' estimated increase can be written for, and the % kept for it. */
  estimateYear: number; estimatePct: number;
  /** Import accounts and customs discount levels of every year loaded (the settings are the company's, not a year's). */
  importAccounts: { account: string; discountPct: number | null }[]; allTiers: number[];
  today: string;
  trmToday: { rate: number; day: string } | null;
  defaults: { origin: string; dest: string; declaredUsd: number };
  last: DhlSaved | null;
};

const saved = (r: { id: string; input: unknown; result: unknown; createdAt: Date; userName: string; applied: unknown; appliedAt: Date | null; appliedBy: string | null }): DhlSaved => ({
  id: r.id, input: r.input as DhlInput, result: r.result as DhlSaved["result"], at: r.createdAt.toISOString(), userName: r.userName,
  applied: (r.applied ?? null) as DhlSaved["applied"], appliedAt: r.appliedAt?.toISOString() ?? null, appliedBy: r.appliedBy,
});

export async function dhlSaved(id: string): Promise<DhlSaved | null> {
  const r = await db.dhlCalc.findUnique({ where: { id } });
  return r ? saved(r) : null;
}

const EN = new Map(COUNTRIES.map((c) => [c.code, c.en]));

/** One year's rate cards as the screen needs them. `date` is the day the rates are taken for. */
export function dhlYearView(date: string, s: DhlSettings): DhlYearView {
  const { t, exact, increasePct } = dhlRatesFor(date, s);
  const eff = dhlEffectiveDate(t, date, increasePct);
  const codes = new Map<string, string>();
  for (const [code, c] of [...Object.entries(t.zones.tdi.countries), ...Object.entries(t.zones.thirdCountry.countries)]) if (!codes.has(code)) codes.set(code, c.name);
  // Colombia is where the accounts are: it is not in DHL's zone tables, and it is one end of every import and export.
  if (!codes.has(DHL_HOME)) codes.set(DHL_HOME, "Colombia");
  const hasDomestic = Object.values(t.accounts).some((a) => !!a.products.DOMESTIC);
  // «Resto de Colombia» goes last; the cities by name.
  const areas = hasDomestic ? Object.entries(t.zones.domestic?.areas ?? {}).map(([code, a]) => ({ code, name: a.name })).sort((a, b) => (a.code === DHL_HOME ? 1 : b.code === DHL_HOME ? -1 : a.name.localeCompare(b.name, "es"))) : [];
  return {
    year: yearOf(date), validFrom: t.meta.validFrom, validTo: t.meta.validTo, exact, increasePct,
    countries: [...codes].map(([code, es]) => ({ code, es, en: EN.get(code) ?? es })),
    split: Object.entries(t.zones.tdi.countries).filter(([, c]) => !!c.zoneByServiceArea).map(([code]) => code),
    areas, limits: t.limits, names: dhlNames(t), renamedFrom: t.renamedFrom ?? {},
    accounts: Object.entries(t.accounts).map(([account, a]) => ({
      account,
      products: Object.fromEntries(Object.entries(a.products).map(([k, p]) => {
        const product = k as DhlProduct;
        const au = dhlAutoUsd(t, account, eff, increasePct, product);
        const view: DhlProductView = {
          name: p.name, currency: dhlCurrency(p), discountPct: dhlDiscount(t, account, product), halfTo: p.halfKgStepsUpToKg ?? DHL_HALF_KG_UP_TO,
          premium: Object.keys(p.premium ?? {}), envelopeMaxKg: p.envelope?.maxKg ?? null, documentsMaxKg: p.documents ? Math.max(...Object.keys(p.documents).map(Number)) : null,
          auto: { oversize: au.oversize.usd, overweight: au.overweight.exempt ? null : au.overweight.usd, nonConveyable: au.nonConveyable.usd },
          options: dhlOptions(t, account, product).map(({ description: _d, ...o }) => o),
        };
        return [k, view];
      })),
    })),
    tiers: Object.keys(t.customsColombia.agenciamientoDiscountTiers).map(Number).sort((a, b) => a - b), customsTier: dhlCustomsTier(t, s.tier),
    exportItems: t.customsColombia.export.map((x) => ({ key: x.key, name: x.name, usd: x.usd ?? 0 })),
  };
}

/** The years the screen can quote with: today's rate cards and, when there is something to quote it with, next
 *  year's (DHL's cards of that year, or an increase to estimate it). They follow the company's settings. */
export type DhlViews = Pick<DhlBlock, "now" | "next" | "estimateYear" | "estimatePct">;
export function dhlViews(today: string, s: DhlSettings): DhlViews {
  const nextDate = dhlShipDate(today, true);
  const nextRates = dhlRatesFor(nextDate, s);
  const estimateYear = dhlEstimateYear();
  return { now: dhlYearView(today, s), next: nextRates.exact || nextRates.increasePct > 0 ? dhlYearView(nextDate, s) : null, estimateYear, estimatePct: dhlEstimateFor(s, estimateYear) };
}

export async function dhlBlock(dealId: string, quoteId?: string | null): Promise<DhlBlock> {
  const today = dhlToday();
  const [cfg, row, values, trm] = await Promise.all([
    getDhlSettings(),
    calcWhere(dealId, quoteId).then((where) => db.dhlCalc.findFirst({ where, orderBy: { createdAt: "desc" } })),
    dutyValues(dealId, quoteId),
    trmFor(today),
  ]);
  const last = row ? saved(row) : null;
  const s = cfg.settings;
  const all = dhlTariffs(), newest = latest();
  const names = [...new Set([...newest.publishedSurchargesUsd, ...(newest.publishedSurchargesCop ?? [])].map((p) => p.name).filter((n) => n !== dhlNames(newest).fuel)), dhlNames(newest).demand];
  const importAccounts = new Map<string, number | null>();
  for (const t of all) for (const a of Object.keys(t.accounts)) if (t.accounts[a].products.IMPORT) importAccounts.set(a, dhlDiscount(t, a, "IMPORT"));
  return {
    ...dhlViews(today, s),
    fuelFlags: [...new Set(names)].map((name) => ({ name, on: fuelAppliesTo(name, s.fuelApplies, newest.renamedFrom) })),
    settings: s, settingsBy: cfg.by, settingsAt: cfg.at?.toISOString() ?? null,
    importAccounts: [...importAccounts].map(([account, discountPct]) => ({ account, discountPct })),
    allTiers: [...new Set(all.flatMap((t) => Object.keys(t.customsColombia.agenciamientoDiscountTiers).map(Number)))].sort((a, b) => a - b),
    today,
    trmToday: trm ? { rate: trm.rate, day: trm.validFrom } : null,
    defaults: { origin: last?.input.origin || values.supplierCountry || "", dest: last?.input.dest || DHL_HOME, declaredUsd: values.productUsd },
    last,
  };
}
