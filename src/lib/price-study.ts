// «Investigar el precio de mercado» on the cost sheet (owner, 2026-12-29).
//
// Same two-reader idea as the internet search for sellers (web-hunt.ts) and the duties check (duty-check.ts): the AI
// searches and reports prices with their sources; SOLU decides how much the result can be trusted by rule (was the
// link really among what the search returned?) and works out the money itself: the Eságara each price would leave is
// calculated on the sheet, from the sheet's own costs. The AI is never given our cost nor the customer's name.
import { after } from "next/server";
import { db } from "./db";
import { AiError, aiResearch } from "./ai";
import { cleanCountry, countryName } from "./customer-fields";
import { calcWhere } from "./quote-options-db";
import { PRICE_KINDS, priceConfidence, type PriceInput, type PriceKind, type PricePiece, type PriceResult, type PriceSource, type PriceView } from "./price-market";

export const PRICE_FEATURE = "PRICE_WEB";
/** A research still "running" after this long was cut off (server restart): it is shown as failed. */
export const PRICE_STALE_MS = 8 * 60_000;
const MAX_PIECES = 30;

type AiSource = { name: string; kind: string; product: string; priceText: string; unitUsd: number; basis: string; year: number; url: string; note: string };
type AiReport = { understood: string; unit: string; sources: AiSource[]; marketLow: number; marketHigh: number; suggestLow: number; suggestHigh: number; why: string; watch: string[]; questions: string[] };

// Nothing here is nullable on purpose: the API allows at most 16 nullable fields in a strict tool schema.
// An empty string or a 0 means "not known".
export const PRICE_SCHEMA = {
  type: "object", additionalProperties: false, required: ["understood", "unit", "sources", "marketLow", "marketHigh", "suggestLow", "suggestHigh", "why", "watch", "questions"],
  properties: {
    understood: { type: "string" },
    unit: { type: "string" },
    sources: {
      type: "array",
      items: {
        type: "object", additionalProperties: false, required: ["name", "kind", "product", "priceText", "unitUsd", "basis", "year", "url", "note"],
        properties: {
          name: { type: "string" }, kind: { type: "string", enum: [...PRICE_KINDS] }, product: { type: "string" }, priceText: { type: "string" },
          unitUsd: { type: "number" }, basis: { type: "string" }, year: { type: "integer" }, url: { type: "string" }, note: { type: "string" },
        },
      },
    },
    marketLow: { type: "number" }, marketHigh: { type: "number" }, suggestLow: { type: "number" }, suggestHigh: { type: "number" },
    why: { type: "string" },
    watch: { type: "array", items: { type: "string" } },
    questions: { type: "array", items: { type: "string" } },
  },
};

const SYSTEM = `You research market prices for Industry Solutions, a trading company that sources industrial spare parts and consumables anywhere in the world and sells them to manufacturing plants in Latin America and the Caribbean. A person on the team is about to quote a customer and needs to know what this item sells for in the market, so the quote is neither left far below what the customer would pay nor priced out of the market.

How it will be used: their system shows your sources side by side in one table, converts nothing itself, and compares each price with the company's own cost, which you are not given. So every price must be converted by you to ONE common unit in US dollars, and you must say exactly how you did it.

Work in this order:
1. Understand the item: what it is, the brand and model if any, and the unit it is sold in. The person tells you the unit they sell it in; use it as the common unit (for example: one roll 20 mm x 33 m; one piece; one kit of four).
2. Find what it sells for. Look for: (a) the same item, same brand and part number, at distributors, the manufacturer's own shop or marketplaces; (b) the original brand the customer most likely uses today, when the item is a replacement for a branded part or consumable; (c) functional equivalents from other known brands; (d) low-cost alternatives such as generic imports: report them so the person knows the floor, even though a trading company usually cannot match them; (e) public import records or customs statistics for the destination country or its neighbours, when they show a price per unit.
3. Convert each price to the common unit in USD. A different width, length, pack size or currency is converted proportionally. Write the arithmetic in "basis", with the exchange rate when it was another currency, and say what the price is: a list price, a quantity price, before or after tax, with or without freight. When a price cannot be converted honestly to the common unit, report unitUsd 0 and explain why in basis.
4. Prices are compared BEFORE international freight and import duties: the seller's own price where the seller is. When a source's price is a landed one (CIF, an import record), say so in basis.

The report:
- understood: one sentence on what the item is.
- unit: the common unit every unitUsd refers to.
- sources: three to eight, the most useful first. name is the seller or the source. kind: SAME_ITEM (same brand and part number), ORIGINAL_BRAND (the branded product this item replaces), EQUIVALENT (another brand that does the same job), LOW_COST (generic or low-cost tier), IMPORT_RECORD (customs or trade data), OTHER. product is what exactly is sold: brand, model, the specification that matters. priceText is the price exactly as the page shows it, with its currency and its own unit. unitUsd is that price for the common unit in US dollars, 0 when it cannot be converted. basis is how you converted it and what the price includes. year is the year of the price, 0 when unknown (a listing live today is this year). url is the page where you read it, copied exactly as it appeared in the search results or as you opened it; never build or guess a link, and leave it empty when the figure came from a search snippet with no stable page. note is what makes this source more or less comparable: a specification that differs, a minimum order, a lead time, the region.
- marketLow and marketHigh: the range where comparable offers sit (the same item, the original brand and real equivalents; not the low-cost tier, not outliers), per common unit in USD. 0 and 0 when you found fewer than two comparable prices.
- suggestLow and suggestHigh: the price range per common unit, in USD and before freight and duties, to aim for when quoting: competitive against what the customer most likely pays today, without giving margin away. Usually somewhat under the original brand or the customer's present source and in line with other equivalents; never anchored on the low-cost tier. 0 and 0 when the evidence does not support a recommendation.
- why: two or three sentences that explain the suggested range from the sources.
- watch: up to five short points to keep in mind before quoting: a specification that differs, a lead time, a cheaper tier that cannot be matched, an old price, a currency risk.
- questions: up to three questions whose answer would sharpen the price: who supplies the customer today, the volume per year, the exact specification.

Honesty matters more than a tidy table: a wrong market price becomes a wrong quote to a customer. Never invent a price, a seller or a link. If you found little, report little and say so in why. Do not speak about the buyer's cost or margin: you do not know them.

When you are done, call the report_prices tool once. Do not write the findings as text.`;

const cn = (code: string) => countryName(code, false) || code;

function prompt(i: PriceInput, lang: string) {
  return [
    `Item: ${i.code ? `${i.code} · ` : ""}${i.description}`,
    `Brand: ${i.brand || "not given: find it if the description or the part number tells"}`,
    `Quantity being quoted: ${i.qty}`,
    `Unit the person sells it in (the common unit): ${i.unit || "one unit, as described in the item"}`,
    `Delivered in: ${i.country ? cn(i.country) : "Latin America (country not given)"}`,
    ...(i.details ? [`What else the person knows: ${i.details}`] : []),
    `Today is ${new Date().toISOString().slice(0, 10)}.`,
    `Write understood, unit, product, basis, note, why, watch and questions in ${lang === "EN" ? "English" : "Spanish"}. Keep brand names, part numbers, the prices as shown and the links exactly as they are.`,
  ].join("\n");
}

// ---------- cleaning what the AI hands back ----------
const s = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.replace(/\s+/g, " ").trim().slice(0, n) : null);
const usd = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 && v < 1e9 ? Math.round(v * 100) / 100 : null);
const flat = (u: string) => { try { const x = new URL(u); return (x.hostname.toLowerCase().replace(/^www\./, "") + x.pathname.replace(/\/+$/, "")).toLowerCase(); } catch { return u.toLowerCase(); } };
const hostOf = (u: string) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; } };
const range = (a: unknown, b: unknown): [number | null, number | null] => { const lo = usd(a), hi = usd(b); return lo != null && hi != null && lo <= hi ? [lo, hi] : [null, null]; };

/** What the AI reported, cleaned and graded. A link the search never returned is kept but marked as not verified. */
export function cleanPrices(r: AiReport, seenUrls: string[]): PriceResult {
  const seen = new Set(seenUrls.map(flat));
  const seenHosts = new Set(seenUrls.map(hostOf).filter(Boolean));
  const thisYear = new Date().getUTCFullYear();
  const keys = new Set<string>();
  const sources: PriceSource[] = (Array.isArray(r?.sources) ? r.sources : []).slice(0, 12).flatMap((x) => {
    const name = s(x?.name, 120);
    if (!name) return [];
    const priceText = s(x.priceText, 160), unitUsd = usd(x.unitUsd);
    // A row with no price at all says nothing about the market.
    if (!priceText && unitUsd == null) return [];
    const key = `${name.toLowerCase()}|${priceText ?? unitUsd}`;
    if (keys.has(key)) return [];
    keys.add(key);
    const raw = s(x.url, 600);
    const url = raw && /^https?:\/\//i.test(raw) ? raw : null;
    const host = url ? hostOf(url) : "";
    const kind = (PRICE_KINDS as readonly string[]).includes(x.kind) ? (x.kind as PriceKind) : "OTHER";
    const year = Number.isInteger(x.year) && x.year >= 1990 && x.year <= thisYear + 1 ? x.year : null;
    return [{ name, kind, product: s(x.product, 200), priceText, unitUsd, basis: s(x.basis, 400), year, url, seen: !!url && (seen.has(flat(url)) || (!!host && seenHosts.has(host))), note: s(x.note, 300) }];
  }).slice(0, 8);
  const priced = sources.filter((x) => x.unitUsd != null);
  const [marketLow, marketHigh] = range(r?.marketLow, r?.marketHigh);
  // A recommendation needs at least one price behind it.
  const [low, high] = priced.length ? range(r?.suggestLow, r?.suggestHigh) : [null, null];
  return {
    understood: s(r?.understood, 300), unit: s(r?.unit, 160), sources, marketLow, marketHigh, low, high, why: s(r?.why, 700),
    confidence: priceConfidence(sources),
    watch: (Array.isArray(r?.watch) ? r.watch : []).map((w) => s(w, 300)).filter((w): w is string => !!w).slice(0, 5),
    questions: (Array.isArray(r?.questions) ? r.questions : []).map((w) => s(w, 200)).filter((w): w is string => !!w).slice(0, 3),
  };
}

/** Runs one research to the end and stores its result. Never throws: a failure is written on the research itself. */
export async function runPriceStudy(id: string): Promise<void> {
  const st = await db.priceStudy.findUnique({ where: { id } });
  if (!st || st.status !== "RUNNING") return;
  const fail = (code: string, note?: string) => db.priceStudy.update({ where: { id }, data: { status: "FAILED", failCode: code, failNote: note?.slice(0, 300) ?? null, finishedAt: new Date() } }).then(() => {}, () => {});
  try {
    const out = await aiResearch<AiReport>({
      feature: PRICE_FEATURE, userName: st.userName, system: SYSTEM, prompt: prompt(st.input as unknown as PriceInput, st.lang),
      report: { name: "report_prices", description: "Hand the market prices found for this item back to the person's cost sheet. Call it exactly once, when the research is finished.", schema: PRICE_SCHEMA },
      maxSearches: 8, maxFetches: 6,
    });
    const result = cleanPrices(out.report, [...out.searchUrls, ...out.fetchedUrls]);
    const done = { result: result as object, searches: out.searches, costUsd: out.costUsd.toFixed(5), finishedAt: new Date() };
    if (!result.sources.some((x) => x.unitUsd != null || x.priceText)) { await db.priceStudy.update({ where: { id }, data: { ...done, status: "FAILED", failCode: "NONE", failNote: result.why } }); return; }
    await db.priceStudy.update({ where: { id }, data: { ...done, status: "DONE" } });
  } catch (e) {
    await fail(e instanceof AiError ? e.code : "ERROR", e instanceof Error && e.message !== (e as AiError).code ? e.message : undefined);
  }
}

/** Starts the research behind the response, so the person sees "investigando…" at once. */
export function launchPriceStudy(id: string) {
  after(() => runPriceStudy(id));
}

// ---------- what the sheet knows ----------

/** The SAVED pieces of the sheet a research works on: the Need's, or a quote's when it was asked from the quote. */
export async function pricePieces(dealId: string, quoteId?: string | null): Promise<{ pieces: PricePiece[]; country: string }> {
  const deal = await db.deal.findUniqueOrThrow({ where: { id: dealId }, select: { account: { select: { country: true } }, items: { orderBy: { id: "asc" }, select: { id: true, qty: true, code: true, description: true } } } });
  const country = cleanCountry(deal.account?.country) ?? "";
  const lines = quoteId ? (await db.quote.findFirst({ where: { id: quoteId, dealId }, select: { lines: { orderBy: { position: "asc" }, select: { id: true, qty: true, code: true, description: true } } } }))?.lines ?? deal.items : deal.items;
  return { pieces: lines.slice(0, MAX_PIECES).map((l, k) => ({ n: k + 1, id: l.id, code: l.code?.trim() || null, description: l.description.slice(0, 300), qty: l.qty })), country };
}

const view = (c: { id: string; status: string; failCode: string | null; failNote: string | null; input: unknown; result: unknown; createdAt: Date; userName: string }): PriceView => {
  const stale = c.status === "RUNNING" && Date.now() - c.createdAt.getTime() > PRICE_STALE_MS;
  return {
    id: c.id, status: stale ? "FAILED" : (c.status as PriceView["status"]), failCode: stale ? "STALE" : c.failCode, failNote: c.failNote,
    input: c.input as PriceInput, result: (c.result ?? null) as PriceResult | null, startedAt: c.createdAt.toISOString(), userName: c.userName,
  };
};

export async function priceView(id: string): Promise<PriceView | null> {
  const c = await db.priceStudy.findUnique({ where: { id } });
  return c ? view(c) : null;
}

export type PriceBlock = { pieces: PricePiece[]; last: PriceView | null; country: string };

/** Everything the block on the sheet needs: the saved pieces, the last research of this sheet and the country to offer. */
export async function priceBlock(dealId: string, quoteId?: string | null): Promise<PriceBlock> {
  const [{ pieces, country }, row] = await Promise.all([
    pricePieces(dealId, quoteId),
    calcWhere(dealId, quoteId).then((where) => db.priceStudy.findFirst({ where, orderBy: { createdAt: "desc" } })),
  ]);
  const last = row ? view(row) : null;
  return { pieces, last, country: last?.input.country || country };
}
