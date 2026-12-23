"use server";

import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { assertCanEdit, canFinance } from "@/lib/permissions";
import { dhlCalc, type DhlAuto, type DhlError, type DhlInput, type DhlShipType } from "@/lib/dhl-calc";
import { dhlEstimateYear, dhlRatesFor, dhlSaved, dhlShipDate, dhlToday, dhlViews, getDhlSettings, saveDhlSettings, stable, type DhlSaved, type DhlSettings, type DhlViews } from "@/lib/dhl-store";

// "Calculadora DHL" on the cost sheet (owner, 2026-12-03). Called from the block itself (components/DhlCalc.tsx),
// which sits inside the sheet's form: nothing here saves the sheet. The amounts reach the sheet's boxes only when
// the person presses «Aplicar al liquidador», and the sheet is then saved by the person as always.

async function editable(dealId: string) {
  const user = await requireUser();
  const deal = await db.deal.findUniqueOrThrow({ where: { id: dealId }, select: { ownerId: true } });
  assertCanEdit(user, deal.ownerId);
  return user;
}

const n = (v: unknown, min: number, max: number, dflt = 0) => { const x = typeof v === "string" ? Number(v.replace(",", ".")) : Number(v); return v != null && v !== "" && Number.isFinite(x) && x >= min && x <= max ? x : dflt; };
const nn = (v: unknown, min: number, max: number): number | null => (v == null || v === "" ? null : (() => { const x = n(v, min, max, NaN); return Number.isNaN(x) ? null : x; })());
const code = (v: unknown) => String(v ?? "").trim().toUpperCase().slice(0, 3);

/** What came from the browser, cleaned. The date, the customs discount tier, the IVA % and the fuel flags are never
 *  taken from the browser: they are today's date and the company's settings. */
function clean(raw: (Partial<DhlInput> & { nextYear?: boolean }) | null | undefined, cfg: DhlSettings, date: string, increasePct: number): DhlInput {
  const c = (raw?.customs ?? {}) as Partial<DhlInput["customs"]>;
  const area = (v: unknown) => String(v ?? "").trim().toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
  const ship = (["PARCEL", "DOCUMENT", "ENVELOPE"] as DhlShipType[]).find((k) => k === raw?.shipType) ?? "PARCEL";
  return {
    date, origin: code(raw?.origin), dest: code(raw?.dest), originArea: area(raw?.originArea), destArea: area(raw?.destArea), miami: !!raw?.miami,
    account: String(raw?.account ?? "").replace(/\D/g, "").slice(0, 12), shipType: ship, premium: String(raw?.premium ?? "").slice(0, 8),
    pieces: (Array.isArray(raw?.pieces) ? raw.pieces : []).slice(0, 60).map((p) => ({ qty: Math.round(n(p?.qty, 1, 999, 1)), kg: n(p?.kg, 0, 100000), l: n(p?.l, 0, 10000), w: n(p?.w, 0, 10000), h: n(p?.h, 0, 10000) })).filter((p) => p.kg > 0),
    autoOff: (Array.isArray(raw?.autoOff) ? raw.autoOff : []).filter((k): k is DhlAuto => k === "oversize" || k === "overweight" || k === "nonConveyable"),
    options: (Array.isArray(raw?.options) ? raw.options : []).slice(0, 80).map((o) => ({ id: String(o?.id ?? "").slice(0, 24), n: nn(o?.n, 0, 1e7) })).filter((o) => /^([pc]\d+|a:\w+)$/.test(o.id)),
    dutiesTaxesUsd: n(raw?.dutiesTaxesUsd, 0, 1e9), declaredValueUsd: n(raw?.declaredValueUsd, 0, 1e9),
    fuelPct: nn(raw?.fuelPct, 0, 200), demandUsdKg: n(raw?.demandUsdKg, 0, 1000), demandUsd: n(raw?.demandUsd, 0, 100000),
    increasePct,
    fuelApplies: cfg.fuelApplies,
    trm: nn(raw?.trm ?? c.trm, 500, 20000),
    customs: {
      on: !!c.on, tier: cfg.tier, ivaPct: cfg.ivaPct,
      dhl24: !!c.dhl24, bodegajeWithDhl24: !!c.bodegajeWithDhl24, onlineProcess: !!c.onlineProcess, parciales: !!c.parciales,
      lines: Math.round(n(c.lines, 0, 9999)), dutiesTaxesCop: n(c.dutiesTaxesCop, 0, 1e13), days: Math.round(n(c.days, 0, 3650)), trm: nn(c.trm, 500, 20000),
      exportItems: (Array.isArray(c.exportItems) ? c.exportItems : []).map((k) => String(k).slice(0, 60)).slice(0, 10),
    },
  };
}

export type DhlCalcAnswer = { ok: true; calc: DhlSaved } | { ok: false; errors: DhlError[] };

/** Works the DHL cost out and keeps the calculation with the Need (inputs and breakdown, as they were today). */
export async function calcDhlForSheet(dealId: string, quoteId: string | null, raw: Partial<DhlInput> & { nextYear?: boolean }): Promise<DhlCalcAnswer> {
  const user = await editable(dealId);
  const cfg = (await getDhlSettings()).settings;
  // The rate cards are of one year: the shipment takes the ones in force the day it leaves (today, or next year when
  // the person says so). A year DHL has not sent the cards of is estimated with the increase kept in the settings
  // (the result says it is an estimate).
  const date = dhlShipDate(dhlToday(), !!raw?.nextYear);
  const { t, increasePct } = dhlRatesFor(date, cfg);
  const input = clean(raw, cfg, date, increasePct);
  const result = dhlCalc(t, input);
  if (!result.ok) return { ok: false, errors: result.errors };
  // The values typed last are offered again next time (fuel changes every month; the demand surcharge by season).
  await saveDhlSettings({ fuelPct: input.fuelPct ?? cfg.fuelPct, demandUsdKg: input.demandUsdKg, trm: input.customs.on && input.customs.trm ? input.customs.trm : result.trm ?? cfg.trm }, user.name, "Últimos valores usados en la Calculadora DHL");
  // Pressing «Calcular» again without changing anything does not pile up copies.
  const prev = await db.dhlCalc.findFirst({ where: { dealId }, orderBy: { createdAt: "desc" }, select: { id: true, quoteId: true, input: true, appliedAt: true } });
  if (prev && !prev.appliedAt && (prev.quoteId ?? null) === (quoteId || null) && stable(prev.input) === stable(input)) return { ok: true, calc: (await dhlSaved(prev.id))! };
  const row = await db.dhlCalc.create({
    data: {
      dealId, quoteId: quoteId || null, input: input as object, result: result as object, tariff: `${t.meta.validFrom}/${t.meta.validTo}`,
      transportUsd: result.transportUsd.toFixed(2), customsUsd: result.customs?.subtotalUsd != null ? result.customs.subtotalUsd.toFixed(2) : null,
      userId: user.id, userName: user.name,
    },
  });
  return { ok: true, calc: (await dhlSaved(row.id))! };
}

const TRANSPORT_TO = ["freightCost", "miscCost"], CUSTOMS_TO = ["customsCost", "miscCost"];

/** «Aplicar al liquidador»: written on the calculation (where each amount went, who, when). The amounts come from
 *  the saved calculation, never from the browser. The sheet itself is saved by the person. */
export async function applyDhl(id: string, to: { transport: string | null; customs: string | null }): Promise<{ ok: true; transportUsd: number; customsUsd: number | null; calc: DhlSaved } | { ok: false }> {
  const row = await db.dhlCalc.findUnique({ where: { id }, select: { dealId: true, transportUsd: true, customsUsd: true } });
  if (!row) return { ok: false };
  const user = await editable(row.dealId);
  const transport = TRANSPORT_TO.includes(String(to?.transport)) ? String(to.transport) : null;
  const customs = row.customsUsd != null && CUSTOMS_TO.includes(String(to?.customs)) ? String(to.customs) : null;
  if (!transport && !customs) return { ok: false };
  await db.dhlCalc.update({ where: { id }, data: { applied: { transport, customs }, appliedAt: new Date(), appliedBy: user.name } });
  return { ok: true, transportUsd: Number(row.transportUsd), customsUsd: row.customsUsd == null ? null : Number(row.customsUsd), calc: (await dhlSaved(id))! };
}

/** The company's settings of the calculator: Gerencia, Dirección Comercial, Finanzas and Administración. */
export async function saveDhlSettingsAction(patch: { importAccount?: string; tier?: number; ivaPct?: number; nextYearPct?: number; fuelApplies?: Record<string, boolean> }): Promise<{ ok: true; settings: DhlSettings; views: DhlViews } | { ok: false }> {
  const user = await requireUser();
  if (!canFinance(user)) return { ok: false };
  // The estimated increase is always for the year after the last rate cards DHL has sent. A value that is not a
  // percentage changes nothing (it must never fall back to an old default under the new year).
  const pct = typeof patch?.nextYearPct === "number" && patch.nextYearPct >= 0 && patch.nextYearPct <= 100 ? patch.nextYearPct : undefined;
  const settings = await saveDhlSettings({ importAccount: patch?.importAccount, tier: patch?.tier, ivaPct: patch?.ivaPct, nextYearPct: pct, nextYearFor: pct == null ? undefined : dhlEstimateYear(), fuelApplies: patch?.fuelApplies }, user.name, "Ajustes de la Calculadora DHL");
  // The screen redraws its years with the new settings (the customs discount level, the estimate).
  return { ok: true, settings, views: dhlViews(dhlToday(), settings) };
}
