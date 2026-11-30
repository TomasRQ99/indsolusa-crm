// What the cost sheet takes from the Excel the team used until now ("DHL LIQUIDADOR DE IMPORT 2025", sheet
// Cotizador; owner, 2026-11-30: "take the best from it and improve the one we have"). Pure: server and browser.
//
// Taken: the usual amounts the Excel opened with, its sliding margin scale (as a SUGGESTION for the Eságara: the
// person still decides), and its note about the export declaration (shown, never enforced). The owner confirmed for
// the scale: no upper limit and no gaps between brackets (the Excel's zeros there were mistakes).
// Not taken, by the owner's decision (2026-11-30, "no financing"): the Excel added a financing cost (0.03333 % per
// day × days) INSIDE the cost. SOLU keeps showing financing beside the Eságara (decision 2026-11-10).
// Same day: "esagara should be modifiable": on a sheet with no price yet the scale fills the Eságara box by itself,
// and the person changes it freely (CostTotal.tsx).

/** [upper bound (exclusive), percent of the subtotal, fixed USD]. */
export const MARGIN_SCALE: readonly [number, number, number][] = [
  [1000, 0.15, 5],
  [2000, 0.14, 8],
  [3000, 0.13, 10],
  [4000, 0.12, 13],
  [5000, 0.10, 15],
  [Infinity, 0.09, 20],
];

/** The Excel's margin in money for a cost ("Esgara & cst admón."). 0 below a cost of 1. */
export function scaleMargin(cost: number): number {
  if (!(cost >= 1)) return 0;
  for (const [limit, pct, fee] of MARGIN_SCALE) if (cost < limit) return cost * pct + fee;
  return 0;
}

/** The same margin as SOLU states an Eságara: a % of the SALE (price = cost ÷ (1 − Eságara)), two decimals, plus
 *  the bracket in words ("15 % + 5"). Null when there is no cost yet. */
export function scaleEsagara(cost: number): { pct: number; margin: number; rule: string } | null {
  const m = scaleMargin(cost);
  if (!(m > 0)) return null;
  const b = MARGIN_SCALE.find(([limit]) => cost < limit)!;
  return { pct: Math.round((m / (cost + m)) * 10000) / 100, margin: Math.round(m * 100) / 100, rule: `${Math.round(b[1] * 100)} % + ${b[2]}` };
}

export const EXPORT_DECLARATION_USD = 42;
export const EXPORT_DECLARATION_OVER = 800;

/** The amounts the Excel opened with, on SOLU's rows. The Excel had more rows; the ones that share a row here are
 *  added: Giro = 45 (pago al proveedor) + 15 (recibir el pago); Aduana = 10 (manejo DHL USA) + 42 (declaración de
 *  exportación) when the goods are over USD 800. */
export function usualCosts(productUsd: number) {
  const declares = productUsd > EXPORT_DECLARATION_OVER;
  return {
    freightCost: 200,
    customsCost: 10 + (declares ? EXPORT_DECLARATION_USD : 0),
    packingCost: 20,
    wireCost: 60,
    declares,
  };
}

/** True when the goods are over USD 800 and "Aduana" does not reach the export declaration: a note, never a stop. */
export const exportDeclarationMissing = (productUsd: number, customs: number) => productUsd > EXPORT_DECLARATION_OVER && customs < EXPORT_DECLARATION_USD;
