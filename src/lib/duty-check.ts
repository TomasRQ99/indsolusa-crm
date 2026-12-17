// "Calcular con IA" beside Impuestos (owner, 2026-11-30): "if AI can check the duties/tariffs using the internet to
// locate where the product comes from and where it is going… a check with AI which would give you the estimated
// rates and based on what, and if exceptions exist, so the user can select one of those rates and it is
// automatically added". And: "include a multiple selection box that allows you to choose more applications to
// consider, such as IVA"; "do not take the base for Colombia, take the base of the country selected".
//
// Same two-reader idea as the internet search for sellers (web-hunt.ts): the AI searches and reports rates with
// their sources; SOLU decides the confidence by rule (was the source really among what the search returned? is it
// an official page?) and works out the money itself (duty.ts).
import { after } from "next/server";
import { db } from "./db";
import { AiError, aiResearch } from "./ai";
import { cleanCountry, countryName } from "./customer-fields";
import { calcWhere, optionCountry } from "./quote-options-db";
import { DUTY_APPS, DUTY_APP_KEYS, DUTY_DEFAULT_TO, cleanApps, gradeOption, officialHost, type DutyApp, type DutyCharge, type DutyInput, type DutyOption, type DutyPiece, type DutyResult } from "./duty";

export const DUTY_FEATURE = "DUTY_WEB";
/** A check still "running" after this long was cut off (server restart): it is shown as failed. */
export const DUTY_STALE_MS = 8 * 60_000;
const MAX_PIECES = 12;

type AiCharge = { application: string; name: string; piece: number; ratePct: number; fixedUsd: number; minUsd: number; maxUsd: number; base: string; note: string };
type AiOption = { title: string; kind: string; basedOn: string; conditions: string; exceptions: string; sources: string[]; charges: AiCharge[] };
type AiReport = {
  valuation: string; valuationNote: string;
  pieces: { n: number; hsCode: string; hsNote: string; madeIn: string; madeInBasis: string }[];
  options: AiOption[]; summary: string; warnings: string[]; questions: string[];
};

// Nothing here is nullable on purpose: the API allows at most 16 nullable fields in a strict tool schema.
// An empty string or a 0 means "not known" / "does not apply".
export const DUTY_SCHEMA = {
  type: "object", additionalProperties: false, required: ["valuation", "valuationNote", "pieces", "options", "summary", "warnings", "questions"],
  properties: {
    valuation: { type: "string", enum: ["FOB", "CIF"] },
    valuationNote: { type: "string" },
    pieces: {
      type: "array",
      items: {
        type: "object", additionalProperties: false, required: ["n", "hsCode", "hsNote", "madeIn", "madeInBasis"],
        properties: { n: { type: "integer" }, hsCode: { type: "string" }, hsNote: { type: "string" }, madeIn: { type: "string" }, madeInBasis: { type: "string", enum: ["STATED", "ASSUMED", "UNKNOWN"] } },
      },
    },
    options: {
      type: "array",
      items: {
        type: "object", additionalProperties: false, required: ["title", "kind", "basedOn", "conditions", "exceptions", "sources", "charges"],
        properties: {
          title: { type: "string" }, kind: { type: "string", enum: ["GENERAL", "PREFERENTIAL", "ADDITIONAL", "EXEMPT", "OTHER"] },
          basedOn: { type: "string" }, conditions: { type: "string" }, exceptions: { type: "string" },
          sources: { type: "array", items: { type: "string" } },
          charges: {
            type: "array",
            items: {
              type: "object", additionalProperties: false, required: ["application", "name", "piece", "ratePct", "fixedUsd", "minUsd", "maxUsd", "base", "note"],
              properties: {
                application: { type: "string", enum: [...DUTY_APP_KEYS] }, name: { type: "string" }, piece: { type: "integer" },
                ratePct: { type: "number" }, fixedUsd: { type: "number" }, minUsd: { type: "number" }, maxUsd: { type: "number" },
                base: { type: "string", enum: ["CUSTOMS_VALUE", "VALUE_PLUS_DUTIES", "FIXED"] }, note: { type: "string" },
              },
            },
          },
        },
      },
    },
    summary: { type: "string" },
    warnings: { type: "array", items: { type: "string" } },
    questions: { type: "array", items: { type: "string" } },
  },
};

const SYSTEM = `You estimate import duties and taxes for Industry Solutions, a trading company that buys industrial spare parts from suppliers anywhere in the world and has them delivered to a destination country. A person on the team is filling the "duties and taxes" line of a cost sheet before quoting a customer. They give you the pieces, the country the goods ship from, the country of manufacture when they know it, the destination country, and which charges they want considered. Search the internet for the rates in force TODAY and hand back a small set of options they can choose from.

How the person will use it: they read your options side by side and pick one; their system then multiplies each rate you reported by the value on their sheet. So report rates and what each is charged on, never amounts in money (except a charge that really is a flat fee), and make each option a COMPLETE scenario: every charge that would be paid under it, among the charges they asked you to consider. Do not include a charge they did not ask for.

Work in this order:
1. Classify each piece: the most likely Harmonized System heading for what the piece is and what it is used in. Give six digits written like 8532.25, and the destination country's national tariff line (eight or ten digits) only when you actually saw it on the tariff schedule; never invent the extra digits. When two headings are plausible, say in hsNote what decides between them.
2. Country of manufacture. Duties depend on where the piece was MADE, not on where it ships from. If the person gave it, use it (STATED). If not, look for where this brand makes this kind of piece; report ASSUMED with the country when a page supports it, UNKNOWN with an empty string when you cannot tell.
3. Find the duty of the destination country for that tariff line, on the destination's official tariff schedule whenever possible (for the United States the HTS at hts.usitc.gov; for Colombia the DIAN tariff; for the European Union TARIC). Then whatever changes it: a free trade agreement between the country of manufacture and the destination and the proof of origin it needs; additional tariffs that depend on the country of manufacture or on the material (for the United States: Section 301 on Chinese-made goods, Section 232 on steel, aluminum and their derivatives, the country-specific additional and reciprocal tariffs in force, anti-dumping and countervailing duties); low-value or informal-entry rules for the value given; exemptions. Tariff measures change often: search for the current state, do not rely on what you remember.
4. The other charges, only those asked for: import VAT or sales tax (say when the destination has none at the border, as in the United States, where sales tax is charged at the sale and usually not on goods bought for resale); customs fees (for the United States the Merchandise Processing Fee with its minimum and maximum, and the Harbor Maintenance Fee for ocean freight only); excise or selective taxes for this kind of product; export taxes or export permits of the country the goods leave from.
5. "valuation": how the DESTINATION country values goods for duty. FOB when it takes the price of the goods without international freight and insurance (the United States). CIF when it takes goods plus freight plus insurance (Colombia, the European Union and most other countries). valuationNote: one sentence naming the rule. Use the destination's own rule, whatever the other countries involved do.

The options. Two to four, the ones a careful customs broker would lay out for this shipment, most likely first. Typical ones: the general rate that applies if nothing else is claimed; the rate under a trade agreement when the piece qualifies and the proof exists; the rate including the additional tariffs that apply if the piece was made in a given country; an exemption or low-value rule when the value given fits it. Only options that could really apply to these pieces between these countries: if a single rate applies and nothing changes it, report one option.
- title: a few words a non-specialist understands ("General rate", "With United States–Colombia trade agreement", "If made in China").
- kind: GENERAL, PREFERENTIAL (needs an agreement and proof of origin), ADDITIONAL (general rate plus extra tariffs), EXEMPT, OTHER.
- basedOn: one or two sentences. Name the tariff line, the rate and the rule it comes from.
- conditions: what must be true or shown for this option to apply (a certificate of origin, the country of manufacture, the value limit). Empty string when nothing is needed.
- exceptions: what would make it not apply or change the rate. Empty string when you know of none.
- sources: the links where you read the rates, copied exactly as they appeared in the search results or as you opened them. Never build or guess a link. An option with no source is still allowed when the rule is well known, but say in basedOn that you did not find the page.
- charges: one entry per charge. application says which of the asked charges it is. name is the charge's own name. piece is the number of the piece it applies to, or 0 when it applies to all pieces alike (use 0 whenever every piece has the same rate). ratePct is the percentage, 0 when it is duty free or a flat fee. base: CUSTOMS_VALUE when charged on the customs value; VALUE_PLUS_DUTIES when charged on the customs value plus the duties (how import VAT is usually charged); FIXED for a flat fee, with the amount in fixedUsd. minUsd and maxUsd: the floor and ceiling of the charge in US dollars when it has them, else 0. A specific duty (per kilogram or per unit) cannot be multiplied by their system: convert it to a flat amount in fixedUsd for the quantity given if you can, and say so in note; otherwise describe it in note with ratePct 0.
- Every option must include the customs duty charge (application DUTY), even at 0%, so the person sees it was looked at.

Honesty matters more than a tidy answer: this is an estimate a person will check with a customs broker, and a wrong rate becomes a wrong price to a customer. Put in "warnings" anything that could change the result and that you could not settle (an uncertain classification, an unknown country of manufacture, a measure announced but not yet in force, a rate you could not confirm on an official page). Put in "questions" up to three short questions whose answer would change the rate. "summary": two or three sentences in plain words with the conclusion.

When you are done, call the report_duties tool once. Do not write the findings as text.`;

const cn = (code: string) => countryName(code, false) || code;

function prompt(i: DutyInput, lang: string) {
  const apps = DUTY_APPS.filter((a) => i.apps.includes(a.k)).map((a) => `${a.k} (${a.en})`).join(", ");
  const lines = [
    `Pieces (number · quantity · part number · description · value of the line in USD):`,
    ...i.pieces.map((p) => `${p.n} · ${p.qty} · ${p.code || "(no part number)"} · ${p.description} · ${p.usd > 0 ? p.usd.toFixed(2) : "not known yet"}`),
    `Ships from: ${cn(i.from)}`,
    `Country of manufacture: ${i.madeIn ? `${cn(i.madeIn)} (given by the person)` : "not known: find it if you can"}`,
    `Delivered to: ${[i.toPlace, cn(i.to)].filter(Boolean).join(", ")}`,
    `Value of the goods: USD ${i.productUsd > 0 ? i.productUsd.toFixed(2) : "not known yet"} · International freight: USD ${i.freightUsd > 0 ? i.freightUsd.toFixed(2) : "not known yet"}`,
    `Charges to consider, and no others: ${apps}`,
    `Today is ${new Date().toISOString().slice(0, 10)}.`,
    `Write titles, basedOn, conditions, exceptions, notes, the charge names, summary, warnings and questions in ${lang === "EN" ? "English" : "Spanish"}. Keep tariff codes, the names of laws and links exactly as they are.`,
  ];
  return lines.join("\n");
}

// ---------- cleaning what the AI hands back ----------
const s = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.replace(/\s+/g, " ").trim().slice(0, n) : null);
const num = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) && v > 0 && v <= max ? Math.round(v * 10000) / 10000 : 0);
const flat = (u: string) => { try { const x = new URL(u); return (x.hostname.toLowerCase().replace(/^www\./, "") + x.pathname.replace(/\/+$/, "")).toLowerCase(); } catch { return u.toLowerCase(); } };
const hsOf = (v: unknown) => { const d = (s(v, 24) ?? "").replace(/\D/g, ""); if (d.length < 4) return null; return [d.slice(0, 4), d.slice(4, 6), d.slice(6, 8), d.slice(8, 10)].filter(Boolean).join("."); };
const countryCode = (v: unknown) => {
  const t = s(v, 60); if (!t) return null;
  return cleanCountry(t) ?? t;
};

/** What the AI reported, cleaned and graded. Charges the person did not ask for are dropped. */
export function cleanReport(r: AiReport, input: DutyInput, seenUrls: string[]): DutyResult {
  const seen = new Set(seenUrls.map(flat));
  const seenHosts = new Set(seenUrls.map((u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; } }));
  const known = new Set(input.pieces.map((p) => p.n));
  const options: DutyOption[] = (Array.isArray(r?.options) ? r.options : []).slice(0, 5).map((o) => {
    const sources = [...new Set((Array.isArray(o?.sources) ? o.sources : []).map((u) => s(u, 600)).filter((u): u is string => !!u && /^https?:\/\//i.test(u)))].slice(0, 5).map((url) => {
      const host = (() => { try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; } })();
      // The exact page, or at least the same site among what the search returned: a link to a site the search
      // never touched may be made up.
      return { url, seen: seen.has(flat(url)) || (!!host && seenHosts.has(host)), official: !!host && officialHost(host) };
    });
    const charges: DutyCharge[] = (Array.isArray(o?.charges) ? o.charges : []).slice(0, 24).flatMap((c) => {
      const app = DUTY_APP_KEYS.find((k) => k === c?.application) as DutyApp | undefined;
      if (!app || !input.apps.includes(app)) return [];
      const base = c.base === "FIXED" || c.base === "VALUE_PLUS_DUTIES" ? c.base : "CUSTOMS_VALUE";
      const piece = Number.isInteger(c.piece) && known.has(c.piece) ? c.piece : 0;
      return [{ app, name: s(c.name, 120) ?? app, piece, ratePct: Math.min(num(c.ratePct, 1000), 1000), fixedUsd: num(c.fixedUsd, 1e7), minUsd: num(c.minUsd, 1e7), maxUsd: num(c.maxUsd, 1e7), base, note: s(c.note, 300) }];
    });
    const kind = (["GENERAL", "PREFERENTIAL", "ADDITIONAL", "EXEMPT", "OTHER"] as const).find((k) => k === o?.kind) ?? "OTHER";
    return { title: s(o?.title, 120) ?? "—", kind, basedOn: s(o?.basedOn, 600) ?? "", conditions: s(o?.conditions, 500), exceptions: s(o?.exceptions, 500), sources, charges, confidence: gradeOption(sources) };
  }).filter((o) => o.charges.length > 0);
  return {
    valuation: r?.valuation === "CIF" ? "CIF" : "FOB", valuationNote: s(r?.valuationNote, 300),
    pieces: (Array.isArray(r?.pieces) ? r.pieces : []).filter((p) => known.has(p?.n)).slice(0, MAX_PIECES).map((p) => {
      const madeIn = countryCode(p.madeIn);
      return { n: p.n, hsCode: hsOf(p.hsCode), hsNote: s(p.hsNote, 300), madeIn, madeInBasis: !madeIn ? "UNKNOWN" as const : p.madeInBasis === "STATED" ? "STATED" as const : "ASSUMED" as const };
    }),
    options, summary: s(r?.summary, 800),
    warnings: (Array.isArray(r?.warnings) ? r.warnings : []).map((w) => s(w, 300)).filter((w): w is string => !!w).slice(0, 6),
    questions: (Array.isArray(r?.questions) ? r.questions : []).map((w) => s(w, 200)).filter((w): w is string => !!w).slice(0, 3),
  };
}

/** Runs one check to the end and stores its result. Never throws: a failure is written on the check itself. */
export async function runDutyCheck(id: string): Promise<void> {
  const ck = await db.dutyCheck.findUnique({ where: { id } });
  if (!ck || ck.status !== "RUNNING") return;
  const fail = (code: string, note?: string) => db.dutyCheck.update({ where: { id }, data: { status: "FAILED", failCode: code, failNote: note?.slice(0, 300) ?? null, finishedAt: new Date() } }).then(() => {}, () => {});
  try {
    const input = ck.input as unknown as DutyInput;
    const out = await aiResearch<AiReport>({
      feature: DUTY_FEATURE, userName: ck.userName, system: SYSTEM, prompt: prompt(input, ck.lang),
      report: { name: "report_duties", description: "Hand the duty and tax options found for these pieces back to the person's cost sheet. Call it exactly once, when the research is finished.", schema: DUTY_SCHEMA },
      maxSearches: 8, maxFetches: 5,
    });
    const result = cleanReport(out.report, input, [...out.searchUrls, ...out.fetchedUrls]);
    if (!result.options.length) { await db.dutyCheck.update({ where: { id }, data: { status: "FAILED", failCode: "NONE", failNote: result.summary, result: result as object, searches: out.searches, costUsd: out.costUsd.toFixed(5), finishedAt: new Date() } }); return; }
    await db.dutyCheck.update({ where: { id }, data: { status: "DONE", result: result as object, searches: out.searches, costUsd: out.costUsd.toFixed(5), finishedAt: new Date() } });
  } catch (e) {
    await fail(e instanceof AiError ? e.code : "ERROR", e instanceof Error && e.message !== (e as AiError).code ? e.message : undefined);
  }
}

/** Starts the check behind the response, so the person sees "consultando…" at once. */
export function launchDutyCheck(id: string) {
  after(() => runDutyCheck(id));
}

// ---------- what the sheet knows ----------
type Line = { qty: number; code: string | null; description: string; unitCost: unknown; unitPrice: unknown };
const n = (v: unknown) => { const x = Number(String(v ?? 0)); return Number.isFinite(x) ? x : 0; };
const cents = (v: number) => Math.round(v * 100) / 100;

/** The pieces with the value of each line in USD. The sheet keeps one total in dollars; it is spread over the
 *  pieces by what each costs (by their sale price, or by units, when a cost is missing). */
function piecesOf(lines: Line[], productUsd: number): DutyPiece[] {
  const use = lines.slice(0, MAX_PIECES);
  const costed = use.length > 0 && use.every((l) => l.unitCost != null && n(l.unitCost) > 0);
  const priced = use.reduce((a, l) => a + n(l.unitPrice) * l.qty, 0) > 0;
  const w = use.map((l) => (costed ? n(l.unitCost) * l.qty : priced ? n(l.unitPrice) * l.qty : Math.max(1, l.qty)));
  const tot = w.reduce((a, x) => a + x, 0);
  return use.map((l, i) => ({ n: i + 1, code: l.code?.trim() || null, description: l.description.slice(0, 300), qty: l.qty, usd: tot > 0 ? cents((productUsd * w[i]) / tot) : 0 }));
}

export type DutyValues = { pieces: DutyPiece[]; productUsd: number; freightUsd: number };
export type DutyDefaults = { from: string; madeIn: string; to: string; toPlace: string; apps: DutyApp[] };
export type DutyView = {
  id: string; status: "RUNNING" | "DONE" | "FAILED"; failCode: string | null; failNote: string | null;
  input: DutyInput; result: DutyResult | null; chosen: number | null; chosenAmount: number | null; chosenAt: string | null; chosenBy: string | null;
  startedAt: string; userName: string;
};

/** The saved values of the sheet a check works on: the Need's, or a quote's when it was asked from the quote. */
export async function dutyValues(dealId: string, quoteId?: string | null): Promise<DutyValues & { supplierCountry: string | null }> {
  const deal = await db.deal.findUniqueOrThrow({ where: { id: dealId }, select: { supplierCost: true, freightCost: true, locatedSupplierId: true, items: { orderBy: { id: "asc" }, select: { qty: true, code: true, description: true, unitCost: true, unitPrice: true } } } });
  const sup = deal.locatedSupplierId ? await db.supplier.findUnique({ where: { id: deal.locatedSupplierId }, select: { country: true } }) : null;
  const supplierCountry = cleanCountry(sup?.country);
  if (quoteId) {
    const q = await db.quote.findFirst({ where: { id: quoteId, dealId }, select: { supplierCost: true, freightCost: true, costCurrency: true, fxRate: true, lines: { orderBy: { id: "asc" }, select: { qty: true, code: true, description: true, unitCost: true, unitPrice: true } } } });
    if (q) {
      const productUsd = cents(n(q.supplierCost) * (q.costCurrency !== "USD" && q.fxRate ? n(q.fxRate) : 1));
      // An option from another source ships from that source's country, not from the one of the Need's supplier.
      const own = await optionCountry(dealId, quoteId);
      return { pieces: piecesOf(q.lines, productUsd), productUsd, freightUsd: cents(n(q.freightCost)), supplierCountry: own.other ? cleanCountry(own.country) : supplierCountry };
    }
  }
  const productUsd = cents(n(deal.supplierCost));
  return { pieces: piecesOf(deal.items, productUsd), productUsd, freightUsd: cents(n(deal.freightCost)), supplierCountry };
}

const view = (c: { id: string; status: string; failCode: string | null; failNote: string | null; input: unknown; result: unknown; chosen: number | null; chosenAmount: unknown; chosenAt: Date | null; chosenBy: string | null; createdAt: Date; userName: string }): DutyView => {
  const stale = c.status === "RUNNING" && Date.now() - c.createdAt.getTime() > DUTY_STALE_MS;
  return {
    id: c.id, status: stale ? "FAILED" : (c.status as DutyView["status"]), failCode: stale ? "STALE" : c.failCode, failNote: c.failNote,
    input: c.input as DutyInput, result: (c.result ?? null) as DutyResult | null,
    chosen: c.chosen, chosenAmount: c.chosenAmount == null ? null : n(c.chosenAmount), chosenAt: c.chosenAt?.toISOString() ?? null, chosenBy: c.chosenBy,
    startedAt: c.createdAt.toISOString(), userName: c.userName,
  };
};

export async function dutyView(id: string): Promise<DutyView | null> {
  const c = await db.dutyCheck.findUnique({ where: { id } });
  return c ? view(c) : null;
}

/** Everything the block on the sheet needs: today's values, the last check of this Need and what to offer in the
 *  boxes (what was asked last time; else the supplier's country and the usual destination). */
export async function dutyBlock(dealId: string, quoteId?: string | null): Promise<{ values: DutyValues; last: DutyView | null; defaults: DutyDefaults }> {
  const [{ supplierCountry, ...values }, row] = await Promise.all([
    dutyValues(dealId, quoteId),
    calcWhere(dealId, quoteId).then((where) => db.dutyCheck.findFirst({ where, orderBy: { createdAt: "desc" } })),
  ]);
  const last = row ? view(row) : null;
  const was = last?.input;
  return {
    values, last,
    defaults: {
      from: was?.from || supplierCountry || "", madeIn: was?.madeIn ?? "",
      to: was?.to || DUTY_DEFAULT_TO.country, toPlace: was ? was.toPlace : DUTY_DEFAULT_TO.place,
      apps: was ? cleanApps(was.apps) : DUTY_APPS.filter((a) => a.on).map((a) => a.k),
    },
  };
}
