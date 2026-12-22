// "Posición arancelaria y restricciones" (owner, 2026-12-07): "Revisar la posición arancelaria del producto al país
// de destino (restricciones de transporte, de importación y otros)".
//
// Same two-reader idea as the duty check (duty-check.ts): the AI classifies and searches, and reports each finding
// with its sources; SOLU decides the confidence by rule (was the source among what the search really returned? is it
// an official page?). A person then confirms it with the customs broker and marks it as reviewed.
import { after } from "next/server";
import { db } from "./db";
import { AiError, aiResearch } from "./ai";
import { COUNTRIES, countryName } from "./customer-fields";
import { gradeOption, officialHost } from "./duty";
import { TARIFF_AREA_KEYS, TARIFF_LEVELS, type TariffArea, type TariffFinding, type TariffInput, type TariffLevel, type TariffPiece, type TariffResult } from "./tariff";

export const TARIFF_FEATURE = "TARIFF_WEB";
/** A check still "running" after this long was cut off (server restart): it is shown as failed. */
export const TARIFF_STALE_MS = 8 * 60_000;
const MAX_PIECES = 12;

type AiFinding = { area: string; level: string; title: string; detail: string; action: string; piece: number; sources: string[] };
type AiReport = {
  pieces: { n: number; hsCode: string; nationalCode: string; heading: string; hsNote: string; madeIn: string; madeInBasis: string }[];
  findings: AiFinding[]; summary: string; warnings: string[]; questions: string[];
};

// Nothing here is nullable on purpose: the API allows at most 16 nullable fields in a strict tool schema.
// An empty string or a 0 means "not known" / "does not apply".
export const TARIFF_SCHEMA = {
  type: "object", additionalProperties: false, required: ["pieces", "findings", "summary", "warnings", "questions"],
  properties: {
    pieces: {
      type: "array",
      items: {
        type: "object", additionalProperties: false, required: ["n", "hsCode", "nationalCode", "heading", "hsNote", "madeIn", "madeInBasis"],
        properties: {
          n: { type: "integer" }, hsCode: { type: "string" }, nationalCode: { type: "string" }, heading: { type: "string" }, hsNote: { type: "string" },
          madeIn: { type: "string" }, madeInBasis: { type: "string", enum: ["STATED", "ASSUMED", "UNKNOWN"] },
        },
      },
    },
    findings: {
      type: "array",
      items: {
        type: "object", additionalProperties: false, required: ["area", "level", "title", "detail", "action", "piece", "sources"],
        properties: {
          area: { type: "string", enum: [...TARIFF_AREA_KEYS] }, level: { type: "string", enum: [...TARIFF_LEVELS] },
          title: { type: "string" }, detail: { type: "string" }, action: { type: "string" }, piece: { type: "integer" },
          sources: { type: "array", items: { type: "string" } },
        },
      },
    },
    summary: { type: "string" },
    warnings: { type: "array", items: { type: "string" } },
    questions: { type: "array", items: { type: "string" } },
  },
};

const SYSTEM = `You review tariff classification and trade restrictions for Industry Solutions, a trading company that buys industrial spare parts, machines and equipment from suppliers anywhere in the world and delivers them to a customer in a destination country (most often Colombia, sometimes the United States or another Latin American country). A negotiator on the team is locating a piece and, before choosing a supplier and promising a date, needs to know two things: under which tariff heading the piece enters the destination country, and whether anything restricts moving it there. They give you the pieces, the country the goods would ship from when they know it, the country of manufacture when they know it, and the destination country. Search the internet for what is in force TODAY.

How the person will use it: they read your findings grouped by area, each marked with how serious it is, then confirm the important ones with their customs broker and their carrier before buying. A restriction found late means goods stuck at customs or a shipment the courier refuses, so they would rather hear "this needs checking, and here is what decides it" than a clean answer that turns out wrong.

1. Classify each piece.
- hsCode: the most likely Harmonized System subheading for what the piece is and what it is used in, six digits written like 8532.25.
- nationalCode: the destination country's own tariff line (ten digits in Colombia's Arancel de Aduanas, eight or ten in the United States HTS, the TARIC code in the European Union) ONLY when you actually saw it on the tariff schedule or a page that quotes it; otherwise an empty string. Never invent the extra digits.
- heading: the text of that heading in plain words (what kind of goods it covers), one short sentence.
- hsNote: when two headings are plausible, what decides between them (the material, the function, whether it is a part or a complete machine). Empty string when the classification is clear.
- madeIn / madeInBasis: STATED when the person gave the country of manufacture; ASSUMED with the country when a page shows where this brand makes this kind of piece; UNKNOWN with an empty string when you cannot tell.

2. Look for what restricts the movement, in four areas. Report at least one finding for EVERY area, so the person sees it was looked at; when you looked and found nothing, report one finding with level NONE that says what you checked.
- TRANSPORT: is the piece, or something inside it, dangerous goods for air transport (lithium or other batteries, magnets, pressurized or gas-filled parts such as accumulators, shock absorbers or extinguishers, flammable liquids, oils, paints, adhesives, aerosols, refrigerants, anything with a UN number), and how that changes the shipment (a dangerous-goods declaration, special packaging, cargo aircraft only, forbidden). Does the express courier refuse or limit it (DHL Express restricted and prohibited commodities), and would its size or weight take it out of courier service into cargo.
- IMPORT: what the DESTINATION country requires or forbids for this tariff line: a prohibition; a prior import licence or registration (for Colombia: licencia previa, which applies among others to used, remanufactured or imperfect goods, and the registro de importación through VUCE); approvals from an agency (for Colombia: INVIMA, ICA, ANLA, Superintendencia de Industria y Comercio, Ministerio de Minas y Energía, Superintendencia de Vigilancia, Indumil; for the United States: FCC, FDA, EPA, DOT, CPSC); a technical regulation the product must show conformity with (for Colombia: RETIE for electrical products, RETILAP for lighting, RETIQ energy labelling, and the others that name this product); quotas.
- EXPORT: what the country the goods LEAVE from requires: export controls on dual-use goods (for the United States the EAR and the ECCN that would apply, or EAR99; for the European Union the dual-use regulation), an export licence, sanctions or embargoes that touch the destination or this kind of product. When the origin country is not known, say what would apply from the United States and from the European Union, the two usual origins.
- OTHER: anti-dumping or safeguard measures on this tariff line from the country of manufacture, labelling or marking rules, what proof of origin a trade agreement would need, anything else a careful customs broker would raise for these pieces between these countries.

For each finding:
- level: NONE (you looked and nothing applies), CHECK (it may apply, depending on something the person must confirm: say what), RESTRICTED (it can be done, but only with a permit, a registration, a declaration or a special way of shipping), PROHIBITED (it cannot be imported, exported or carried that way).
- title: a few words a non-specialist understands ("Contains a lithium battery", "Needs RETIE certificate", "No import licence needed").
- detail: two or three sentences: what the rule is, where it comes from, and why it applies or does not apply to this piece.
- action: what the person should do about it, one sentence ("Ask the supplier for the battery's UN 38.3 test summary and its watt-hours"). Empty string for a NONE finding.
- piece: the number of the piece it is about, or 0 when it is about all of them.
- sources: the links where you read it, copied exactly as they appeared in the search results or as you opened them. Never build or guess a link. A finding with no source is allowed when the rule is well known, but say in detail that you did not find the page.

Rules change often and this area is full of half-remembered rules: search for the current state on official pages (the destination's customs and trade ministry, the tariff schedule, the agency that issues the permit, IATA, the carrier) instead of relying on what you remember. Do not report a restriction just because it exists for some product in the same chapter: it has to plausibly apply to THIS piece. Equally, do not report NONE for an area you could not actually check: use CHECK and say what is missing.

"warnings": anything that could change the result and that you could not settle (an uncertain classification, an unknown country of manufacture or origin, a rule you could not confirm on an official page). "questions": up to three short questions to ask the supplier or the customer whose answer would change a finding (does it contain a battery, is it new or used, what is it made of). "summary": two or three sentences in plain words: the heading, and the one or two things that most need attention, or that nothing was found.

This is an indication for a person to confirm with the customs broker and the carrier, never a ruling. When you are done, call the report_tariff tool once. Do not write the findings as text.`;

const cn = (code: string) => countryName(code, false) || code;

function prompt(i: TariffInput, lang: string) {
  return [
    `Pieces (number · quantity · part number · description):`,
    ...i.pieces.map((p) => `${p.n} · ${p.qty} · ${p.code || "(no part number)"} · ${p.description}`),
    `Ships from: ${i.from ? cn(i.from) : "not known yet (no supplier chosen)"}`,
    `Country of manufacture: ${i.madeIn ? `${cn(i.madeIn)} (given by the person)` : "not known: find it if you can"}`,
    `Destination country: ${cn(i.to)}`,
    `Today is ${new Date().toISOString().slice(0, 10)}.`,
    `Write heading, hsNote, the titles, details, actions, summary, warnings and questions in ${lang === "EN" ? "English" : "Spanish"}. Keep tariff codes, the names of laws, agencies and regulations, and links exactly as they are.`,
  ].join("\n");
}

// ---------- cleaning what the AI hands back ----------
const s = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.replace(/\s+/g, " ").trim().slice(0, n) : null);
const flat = (u: string) => { try { const x = new URL(u); return (x.hostname.toLowerCase().replace(/^www\./, "") + x.pathname.replace(/\/+$/, "")).toLowerCase(); } catch { return u.toLowerCase(); } };
const hostOf = (u: string) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; } };
const dotted = (v: unknown, min: number) => { const d = (s(v, 24) ?? "").replace(/\D/g, ""); if (d.length < min) return null; return [d.slice(0, 4), d.slice(4, 6), d.slice(6, 8), d.slice(8, 10)].filter(Boolean).join("."); };
const countryCode = (v: unknown) => {
  const t = s(v, 60); if (!t) return null;
  const hit = COUNTRIES.find((c) => c.code === t.toUpperCase() || c.en.toLowerCase() === t.toLowerCase() || c.es.toLowerCase() === t.toLowerCase());
  return hit?.code ?? t;
};
const list = (v: unknown, n: number, max: number) => (Array.isArray(v) ? v : []).map((w) => s(w, n)).filter((w): w is string => !!w).slice(0, max);

/** What the AI reported, cleaned and graded. */
export function cleanTariff(r: AiReport, input: TariffInput, seenUrls: string[]): TariffResult {
  const seen = new Set(seenUrls.map(flat));
  const seenHosts = new Set(seenUrls.map(hostOf));
  const known = new Set(input.pieces.map((p) => p.n));
  const findings: TariffFinding[] = (Array.isArray(r?.findings) ? r.findings : []).slice(0, 24).flatMap((f) => {
    const area = TARIFF_AREA_KEYS.find((k) => k === f?.area) as TariffArea | undefined;
    const title = s(f?.title, 140), detail = s(f?.detail, 700);
    if (!area || !title || !detail) return [];
    const level = (TARIFF_LEVELS.find((k) => k === f.level) ?? "CHECK") as TariffLevel;
    const sources = [...new Set(list(f.sources, 600, 8).filter((u) => /^https?:\/\//i.test(u)))].slice(0, 4).map((url) => {
      const host = hostOf(url);
      // The exact page, or at least the same site among what the search returned: a link to a site the search
      // never touched may be made up.
      return { url, seen: seen.has(flat(url)) || (!!host && seenHosts.has(host)), official: !!host && officialHost(host) };
    });
    return [{ area, level, title, detail, action: level === "NONE" ? null : s(f.action, 300), piece: Number.isInteger(f.piece) && known.has(f.piece) ? f.piece : 0, sources, confidence: gradeOption(sources) }];
  });
  return {
    pieces: (Array.isArray(r?.pieces) ? r.pieces : []).filter((p) => known.has(p?.n)).slice(0, MAX_PIECES).map((p) => {
      const madeIn = countryCode(p.madeIn);
      const hsCode = dotted(p.hsCode, 4);
      const nat = dotted(p.nationalCode, 8);
      return { n: p.n, hsCode: hsCode ? hsCode.split(".").slice(0, 2).join(".") : null, nationalCode: nat, heading: s(p.heading, 300), hsNote: s(p.hsNote, 400), madeIn, madeInBasis: !madeIn ? "UNKNOWN" as const : p.madeInBasis === "STATED" ? "STATED" as const : "ASSUMED" as const };
    }),
    findings, summary: s(r?.summary, 900), warnings: list(r?.warnings, 300, 6), questions: list(r?.questions, 200, 3),
  };
}

/** Runs one check to the end and stores its result. Never throws: a failure is written on the check itself. */
export async function runTariffCheck(id: string): Promise<void> {
  const ck = await db.tariffCheck.findUnique({ where: { id } });
  if (!ck || ck.status !== "RUNNING") return;
  try {
    const input = ck.input as unknown as TariffInput;
    const out = await aiResearch<AiReport>({
      feature: TARIFF_FEATURE, userName: ck.userName, system: SYSTEM, prompt: prompt(input, ck.lang),
      report: { name: "report_tariff", description: "Hand the tariff classification and the restrictions found for these pieces back to the person's screen. Call it exactly once, when the research is finished.", schema: TARIFF_SCHEMA },
      maxSearches: 8, maxFetches: 5,
    });
    const result = cleanTariff(out.report, input, [...out.searchUrls, ...out.fetchedUrls]);
    const empty = !result.pieces.some((p) => p.hsCode) && !result.findings.length;
    await db.tariffCheck.update({ where: { id }, data: { status: empty ? "FAILED" : "DONE", failCode: empty ? "NONE" : null, failNote: empty ? result.summary?.slice(0, 300) ?? null : null, result: result as object, searches: out.searches, costUsd: out.costUsd.toFixed(5), finishedAt: new Date() } });
  } catch (e) {
    await db.tariffCheck.update({ where: { id }, data: { status: "FAILED", failCode: e instanceof AiError ? e.code : "ERROR", failNote: e instanceof Error && e.message !== (e as AiError).code ? e.message.slice(0, 300) : null, finishedAt: new Date() } }).then(() => {}, () => {});
  }
}

/** Starts the check behind the response, so the person sees "revisando…" at once. */
export function launchTariffCheck(id: string) {
  after(() => runTariffCheck(id));
}

// ---------- what the Need knows ----------
export type TariffDefaults = { from: string; madeIn: string; to: string };
export type TariffView = {
  id: string; status: "RUNNING" | "DONE" | "FAILED"; failCode: string | null; failNote: string | null;
  input: TariffInput; result: TariffResult | null; startedAt: string; userName: string;
  confirmedAt: string | null; confirmedBy: string | null; confirmedNote: string | null;
};

const view = (c: { id: string; status: string; failCode: string | null; failNote: string | null; input: unknown; result: unknown; createdAt: Date; userName: string; confirmedAt: Date | null; confirmedBy: string | null; confirmedNote: string | null }): TariffView => {
  const stale = c.status === "RUNNING" && Date.now() - c.createdAt.getTime() > TARIFF_STALE_MS;
  return {
    id: c.id, status: stale ? "FAILED" : (c.status as TariffView["status"]), failCode: stale ? "STALE" : c.failCode, failNote: c.failNote,
    input: c.input as TariffInput, result: (c.result ?? null) as TariffResult | null, startedAt: c.createdAt.toISOString(), userName: c.userName,
    confirmedAt: c.confirmedAt?.toISOString() ?? null, confirmedBy: c.confirmedBy, confirmedNote: c.confirmedNote,
  };
};

export async function tariffView(id: string): Promise<TariffView | null> {
  const c = await db.tariffCheck.findUnique({ where: { id } });
  return c ? view(c) : null;
}

const isCountry = (c: string | null | undefined): c is string => !!c && COUNTRIES.some((x) => x.code === c);

/** The pieces of the Need as the check will see them. */
export async function tariffPieces(dealId: string): Promise<TariffPiece[]> {
  const items = await db.dealItem.findMany({ where: { dealId }, orderBy: { id: "asc" }, take: MAX_PIECES, select: { qty: true, code: true, description: true } });
  return items.map((l, i) => ({ n: i + 1, code: l.code?.trim() || null, description: l.description.slice(0, 300), qty: l.qty }));
}

/** Everything the block needs: the pieces, the last check of this Need, and what to offer in the boxes (what was
 *  asked last time; else the chosen supplier's country and the country the customer receives the goods in). */
export async function tariffBlock(dealId: string): Promise<{ pieces: TariffPiece[]; last: TariffView | null; defaults: TariffDefaults }> {
  const [pieces, row, deal] = await Promise.all([
    tariffPieces(dealId),
    db.tariffCheck.findFirst({ where: { dealId }, orderBy: { createdAt: "desc" } }),
    db.deal.findUniqueOrThrow({ where: { id: dealId }, select: { locatedSupplierId: true, account: { select: { country: true, shipSame: true, shipCountry: true } } } }),
  ]);
  const sup = deal.locatedSupplierId ? await db.supplier.findUnique({ where: { id: deal.locatedSupplierId }, select: { country: true } }) : null;
  const supCountry = countryCode(sup?.country);
  const dest = !deal.account.shipSame && isCountry(deal.account.shipCountry) ? deal.account.shipCountry : deal.account.country;
  const last = row ? view(row) : null;
  const was = last?.input;
  // Destination with no customer country (owner, 2026-12-22): "país de entrega del cliente, y si no, Estados Unidos".
  return { pieces, last, defaults: { from: was?.from ?? (isCountry(supCountry) ? supCountry : ""), madeIn: was?.madeIn ?? "", to: was?.to || (isCountry(dest) ? dest : "US") } };
}

/** One line for other screens: the last finished check of the Need, in short. */
export async function tariffSummary(dealId: string): Promise<{ id: string; to: string; codes: string[]; worst: TariffLevel; confirmed: boolean; at: Date } | null> {
  const row = await db.tariffCheck.findFirst({ where: { dealId, status: "DONE" }, orderBy: { createdAt: "desc" }, select: { id: true, input: true, result: true, confirmedAt: true, createdAt: true } });
  if (!row?.result) return null;
  const r = row.result as unknown as TariffResult;
  const rank = { NONE: 0, CHECK: 1, RESTRICTED: 2, PROHIBITED: 3 } as const;
  const worst = r.findings.reduce<TariffLevel>((w, x) => (rank[x.level] > rank[w] ? x.level : w), "NONE");
  return { id: row.id, to: (row.input as unknown as TariffInput).to, codes: [...new Set(r.pieces.map((p) => p.nationalCode ?? p.hsCode).filter((c): c is string => !!c))], worst, confirmed: !!row.confirmedAt, at: row.createdAt };
}
