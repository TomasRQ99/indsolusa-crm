import { readFileSync } from "node:fs";
import path from "node:path";
import { db } from "./db";
import { trmFor } from "./fx";
import { COUNTRIES } from "./customer-fields";
import { dutyValues } from "./duty-check";
import { calcWhere } from "./quote-options-db";
import { DHL_NAMES, FUEL_APPLIES_BY_DEFAULT, dhlAutoUsd, dhlEffectiveDate, dhlOptions, type DhlInput, type DhlOption, type DhlProduct, type DhlResult, type DhlTariff } from "./dhl-calc";

// Server side of the DHL calculator (lib/dhl-calc.ts has the rules): the rate cards, the settings and the saved
// calculations. The rate cards are read here and never sent to the browser: the block on the sheet only receives
// what it needs to draw its boxes (countries, the checklist of surcharges, the limits).
//
// REPLACING THE RATE CARDS (2027): put the new file at prisma/data/dhl-tarifas.json with the same structure. No code
// changes; the validity warning on screen follows meta.validFrom / meta.validTo of the file.

let cache: DhlTariff | null = null;
export function dhlTariff(): DhlTariff {
  if (!cache) cache = JSON.parse(readFileSync(path.join(process.cwd(), "prisma", "data", "dhl-tarifas.json"), "utf8")) as DhlTariff;
  return cache;
}

// ---------- settings (MarketSetting "dhlCalc", versioned like the other company settings) ----------
export const DHL_SETTINGS_KEY = "dhlCalc";
export type DhlSettings = {
  /** Account offered first for imports (there are two). */
  importAccount: string;
  /** Discount tier of the customs agency tariff, 0–45. */
  tier: number;
  /** IVA % on the customs agency subtotal. */
  ivaPct: number;
  /** Estimated increase of the rates for the year after the rate cards' validity, % (owner, 2026-12-03: "in 2027
   *  the prices will increase 7,70 %"). Used until the new rate cards replace the file. 0 = no estimate. */
  nextYearPct: number;
  /** Last values typed, offered again next time. */
  fuelPct: number | null; demandUsdKg: number; trm: number | null;
  /** Surcharge name → the fuel % applies to it (only the ones changed from the default). */
  fuelApplies: Record<string, boolean>;
};
/** IVA: Colombia's general rate, as a starting value (the tariff only says "no incluyen IVA"). */
const DEFAULT_IVA_PCT = 19;
/** The increase the owner announced for 2027. */
const DEFAULT_NEXT_YEAR_PCT = 7.7;

/** JSON with the keys in order: the database hands a stored object back with its keys rearranged. */
export const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as object).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

const num = (v: unknown, min: number, max: number): number | null => { const x = typeof v === "string" ? Number(v.replace(",", ".")) : Number(v); return v != null && v !== "" && Number.isFinite(x) && x >= min && x <= max ? x : null; };

export function cleanDhlSettings(v: Partial<Record<keyof DhlSettings, unknown>>, t: DhlTariff): DhlSettings {
  const accounts = Object.keys(t.accounts).filter((a) => !!t.accounts[a].products.IMPORT);
  const tiers = Object.keys(t.customsColombia.agenciamientoDiscountTiers).map(Number);
  const flags = v.fuelApplies && typeof v.fuelApplies === "object" ? Object.entries(v.fuelApplies as Record<string, unknown>).filter(([k, x]) => typeof x === "boolean" && k.length <= 120).slice(0, 200) : [];
  return {
    importAccount: accounts.includes(String(v.importAccount)) ? String(v.importAccount) : accounts[0] ?? "",
    tier: tiers.includes(Number(v.tier)) ? Number(v.tier) : 0,
    ivaPct: num(v.ivaPct, 0, 100) ?? DEFAULT_IVA_PCT,
    nextYearPct: num(v.nextYearPct, 0, 100) ?? DEFAULT_NEXT_YEAR_PCT,
    fuelPct: num(v.fuelPct, 0, 200), demandUsdKg: num(v.demandUsdKg, 0, 1000) ?? 0, trm: num(v.trm, 500, 20000),
    fuelApplies: Object.fromEntries(flags) as Record<string, boolean>,
  };
}

export async function getDhlSettings(): Promise<{ settings: DhlSettings; version: number; by: string | null; at: Date | null }> {
  const s = await db.marketSetting.findFirst({ where: { key: DHL_SETTINGS_KEY }, orderBy: { version: "desc" } });
  return { settings: cleanDhlSettings((s?.value ?? {}) as Partial<DhlSettings>, dhlTariff()), version: s?.version ?? 0, by: s?.updatedByName ?? null, at: s?.createdAt ?? null };
}

/** Writes a new version only when something really changed. */
export async function saveDhlSettings(patch: Partial<DhlSettings>, byName: string, reason: string): Promise<DhlSettings> {
  const cur = await getDhlSettings();
  const given = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
  const next = cleanDhlSettings({ ...cur.settings, ...given }, dhlTariff());
  if (cur.version > 0 && stable(next) === stable(cur.settings)) return next;
  await db.marketSetting.create({ data: { key: DHL_SETTINGS_KEY, version: cur.version + 1, value: next as object, updatedByName: byName, reason } });
  return next;
}

// ---------- what the block on the sheet receives ----------
export type DhlSaved = { id: string; input: DhlInput; result: Extract<DhlResult, { ok: true }>; at: string; userName: string; applied: { transport: string | null; customs: string | null } | null; appliedAt: string | null; appliedBy: string | null };
export type DhlAccountView = {
  account: string; discountPct: number | null;
  products: Partial<Record<DhlProduct, { name: string; premium: string[]; envelopeMaxKg: number | null; documentsMaxKg: number | null }>>;
  /** Automatic surcharges, per piece: null = this account does not pay it. */
  oversizeUsd: number | null; overweightUsd: number | null; nonConveyableUsd: number | null;
  /** The same three for a shipment of next year (DHL's newer published value, or this year's plus the increase). */
  next: { oversizeUsd: number | null; overweightUsd: number | null; nonConveyableUsd: number | null };
  options: Omit<DhlOption, "description">[];
};
export type DhlBlock = {
  countries: { code: string; es: string; en: string }[];
  /** Countries whose zone depends on the service area (the USA: Miami area). */
  split: string[];
  limits: DhlTariff["limits"];
  accounts: DhlAccountView[];
  tiers: number[];
  exportItems: { key: string; name: string; usd: number }[];
  /** Every surcharge the fuel flag can be set for, with today's value. */
  fuelFlags: { name: string; on: boolean }[];
  settings: DhlSettings; settingsBy: string | null; settingsAt: string | null;
  today: string; validFrom: string; validTo: string;
  trmToday: { rate: number; day: string } | null;
  defaults: { origin: string; dest: string; declaredUsd: number };
  last: DhlSaved | null;
};

/** Today in Bogotá, yyyy-mm-dd: the date of the quote for the validity of the rate cards. */
export const dhlToday = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);

const saved = (r: { id: string; input: unknown; result: unknown; createdAt: Date; userName: string; applied: unknown; appliedAt: Date | null; appliedBy: string | null }): DhlSaved => ({
  id: r.id, input: r.input as DhlInput, result: r.result as DhlSaved["result"], at: r.createdAt.toISOString(), userName: r.userName,
  applied: (r.applied ?? null) as DhlSaved["applied"], appliedAt: r.appliedAt?.toISOString() ?? null, appliedBy: r.appliedBy,
});

export async function dhlSaved(id: string): Promise<DhlSaved | null> {
  const r = await db.dhlCalc.findUnique({ where: { id } });
  return r ? saved(r) : null;
}

export async function dhlBlock(dealId: string, quoteId?: string | null): Promise<DhlBlock> {
  const t = dhlTariff();
  const today = dhlToday();
  const [cfg, row, values, trm] = await Promise.all([
    getDhlSettings(),
    calcWhere(dealId, quoteId).then((where) => db.dhlCalc.findFirst({ where, orderBy: { createdAt: "desc" } })),
    dutyValues(dealId, quoteId),
    trmFor(today),
  ]);
  const last = row ? saved(row) : null;
  const en = new Map(COUNTRIES.map((c) => [c.code, c.en]));
  const codes = new Map<string, string>();
  for (const [code, c] of [...Object.entries(t.zones.tdi.countries), ...Object.entries(t.zones.thirdCountry.countries)]) if (!codes.has(code)) codes.set(code, c.name);
  // Colombia is where the accounts are: it is not in DHL's zone tables, and it is one end of every import and export.
  if (!codes.has("CO")) codes.set("CO", "Colombia");
  const perPiece = (name: string) => { const c = t.publishedSurchargesUsd.find((p) => p.name === name)?.calc; return c?.type === "perPiece" ? c.usd : null; };
  const names = [...new Set([...t.publishedSurchargesUsd.map((p) => p.name).filter((n) => n !== DHL_NAMES.fuel), DHL_NAMES.demand])];
  return {
    countries: [...codes].map(([code, es]) => ({ code, es, en: en.get(code) ?? es })),
    split: Object.entries(t.zones.tdi.countries).filter(([, c]) => !!c.zoneByServiceArea).map(([code]) => code),
    limits: t.limits,
    accounts: Object.entries(t.accounts).map(([account, a]) => ({
      account, discountPct: Object.values(a.discountPercentAlreadyApplied ?? {})[0] ?? null,
      products: Object.fromEntries(Object.entries(a.products).map(([k, p]) => [k, { name: p.name, premium: Object.keys(p.premium ?? {}), envelopeMaxKg: p.envelope?.maxKg ?? null, documentsMaxKg: p.documents ? Math.max(...Object.keys(p.documents).map(Number)) : null }])),
      oversizeUsd: a.accountSurcharges?.oversizePiece?.usdPerPiece ?? perPiece(DHL_NAMES.oversize),
      overweightUsd: a.accountSurcharges?.overweightPiece?.exempt ? null : a.accountSurcharges?.overweightPiece?.usdPerPiece ?? perPiece(DHL_NAMES.overweight),
      nonConveyableUsd: perPiece(DHL_NAMES.nonConveyable),
      next: ((n) => ({ oversizeUsd: n.oversize.usd, overweightUsd: n.overweight.exempt ? null : n.overweight.usd, nonConveyableUsd: n.nonConveyable.usd }))(dhlAutoUsd(t, account, dhlEffectiveDate(t, t.meta.validTo, cfg.settings.nextYearPct), cfg.settings.nextYearPct)),
      options: dhlOptions(t, account).map(({ description: _d, ...o }) => o),
    })),
    tiers: Object.keys(t.customsColombia.agenciamientoDiscountTiers).map(Number).sort((a, b) => a - b),
    exportItems: t.customsColombia.export.map((x) => ({ key: x.key, name: x.name, usd: x.usd ?? 0 })),
    fuelFlags: names.map((name) => ({ name, on: cfg.settings.fuelApplies[name] ?? FUEL_APPLIES_BY_DEFAULT.includes(name) })),
    settings: cfg.settings, settingsBy: cfg.by, settingsAt: cfg.at?.toISOString() ?? null,
    today, validFrom: t.meta.validFrom, validTo: t.meta.validTo,
    trmToday: trm ? { rate: trm.rate, day: trm.validFrom } : null,
    defaults: { origin: last?.input.origin || values.supplierCountry || "", dest: last?.input.dest || "CO", declaredUsd: values.productUsd },
    last,
  };
}
