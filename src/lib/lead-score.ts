// Puntaje de cada vendedor encontrado en internet (owner, 2026-12-03): "cuando localizamos en internet a través de la
// herramienta, donde nos da todos los proveedores potenciales, quisiéramos que les diera un puntaje basándose en
// precio, localización, confianza, etc, los factores compartidos anteriormente".
//
// The score is worked out HERE, by rule, from what the search already stored about each seller. The AI gives no
// opinion on it. What is not known scores nothing in that factor and the card says so, so the person can see what
// to ask the seller. A seller the team has already bought from and rated carries that rating into the score.
import { db } from "./db";
import { problemsText, ratingSummaries, scoreText } from "./supplier-rating";
import { repLevel, reputations } from "./supplier-reputation";

export type ScoreKey = "trust" | "price" | "availability" | "place" | "contact" | "kind" | "history";
export type ScorePart = { key: ScoreKey; es: string; en: string; points: number; max: number; whyEs: string; whyEn: string };
export type KnownSupplier = { id: string; name: string; avg: number | null; count: number; /** reports that it lied or stopped answering */ serious: number; reportsEs: string | null; reportsEn: string | null; /** internal reputation 0-100 (supplier-reputation.ts), null without history */ rep: number | null; /** purchases whose arrival SOLU measured */ arrivals: number };
export type LeadScore = { total: number; parts: ScorePart[]; known: KnownSupplier | null };

/** How much each factor weighs. They add up to 100; the team's own rating then moves the total up or down. */
export const SCORE_MAX: Record<Exclude<ScoreKey, "history">, number> = { trust: 30, price: 20, availability: 15, place: 15, contact: 10, kind: 10 };
/** The most the team's rating of a seller we already bought from adds or takes away. */
export const HISTORY_SWING = 10;
/** From this total the score shows green; under SCORE_LOW it shows grey. */
export const SCORE_GOOD = 70;
export const SCORE_LOW = 45;
export const scoreTone = (total: number) => (total >= SCORE_GOOD ? "ok" : total >= SCORE_LOW ? "attn" : "wait");

type Lead = {
  id: string; huntId: string; seller: string; sellerKind: string; country: string | null; host: string; confidence: string;
  price: unknown; currency: string | null; availability: string | null; email: string | null; phone: string | null; contactUrl: string | null;
  supplierId?: string | null;
};

const fold = (v: string) => v.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
const USA = new Set(["usa", "us", "u s", "u s a", "united states", "united states of america", "estados unidos", "ee uu", "eeuu", "america"]);
const COL = new Set(["colombia", "co", "col"]);
/** One word for a country written in different ways, so "USA" and "Estados Unidos" are the same place. */
export const countryKey = (v: string | null | undefined) => { const f = fold(v ?? ""); return !f ? "" : USA.has(f) ? "usa" : COL.has(f) ? "colombia" : f; };

export const IN_STOCK = /in stock|en stock|en existencia|disponible|available|ships today|ship today|same day|entrega inmediata|inmediat|ready to ship|listo para despacho|\b\d+\s*(pcs|pieces|units|unidades|piezas|und)\b/i;
export const NO_STOCK = /out of stock|agotad|sin existencia|sin stock|no disponible|not available|unavailable|backorder|back order|discontinu|descontinuad|obsolet|sold out|bajo pedido|on request|lead time|plazo de|semanas|weeks/i;

/** The score of each seller. Prices are compared only between sellers of the same search and the same currency. */
export function scoreLeads(leads: Lead[], deliveryCountry: (huntId: string) => string, known: Map<string, KnownSupplier>): Map<string, LeadScore> {
  const out = new Map<string, LeadScore>();
  const priceOf = (l: Lead) => { const n = l.price == null ? NaN : Number(l.price); return Number.isFinite(n) && n > 0 ? n : null; };
  for (const l of leads) {
    const parts: ScorePart[] = [];
    const add = (key: ScoreKey, es: string, en: string, points: number, max: number, whyEs: string, whyEn: string) => parts.push({ key, es, en, points: Math.round(points), max, whyEs, whyEn });

    // Confianza: is the piece really there? Taken from the confidence SOLU already decided by rule.
    const tr = l.confidence === "HIGH" ? 1 : l.confidence === "MEDIUM" ? 0.6 : 0.2;
    add("trust", "Confianza", "Confidence", SCORE_MAX.trust * tr, SCORE_MAX.trust,
      l.confidence === "HIGH" ? "el número de parte exacto se vio en su página" : l.confidence === "MEDIUM" ? "todo indica que la tienen, falta comprobarlo en la página" : "la pieza no se vio publicada: hay que preguntarle",
      l.confidence === "HIGH" ? "the exact part number was seen on their page" : l.confidence === "MEDIUM" ? "everything suggests they have it, still to be checked on the page" : "the piece was not seen listed: they have to be asked");

    // Precio: against the other sellers of the same search that show a price in the same currency.
    const p = priceOf(l);
    const peers = leads.filter((x) => x.huntId === l.huntId && priceOf(x) != null && (x.currency ?? "") === (l.currency ?? "")).map((x) => priceOf(x)!);
    if (p == null) add("price", "Precio", "Price", 0, SCORE_MAX.price, "no publica el precio: pídelo", "no price shown: ask for it");
    else if (peers.length < 2) add("price", "Precio", "Price", SCORE_MAX.price * 0.7, SCORE_MAX.price, `publica el precio; no hay otro en ${l.currency ?? "la misma moneda"} para comparar`, `shows the price; no other one in ${l.currency ?? "the same currency"} to compare with`);
    else {
      const min = Math.min(...peers);
      const ratio = min / p; // 1 = the cheapest
      const over = Math.round((p / min - 1) * 100);
      add("price", "Precio", "Price", SCORE_MAX.price * Math.max(0.3, ratio), SCORE_MAX.price,
        p === min ? `el precio más bajo de los ${peers.length} que lo publican en ${l.currency ?? "esa moneda"}` : `${over} % por encima del más bajo de los ${peers.length} que lo publican en ${l.currency ?? "esa moneda"}`,
        p === min ? `the lowest price of the ${peers.length} that show it in ${l.currency ?? "that currency"}` : `${over} % above the lowest of the ${peers.length} that show it in ${l.currency ?? "that currency"}`);
    }

    // Disponibilidad: what the page says about stock.
    const av = l.availability ?? "";
    if (!av) add("availability", "Disponibilidad", "Availability", 0, SCORE_MAX.availability, "la página no dice si la tienen: pregúntalo", "the page does not say whether they have it: ask");
    else if (NO_STOCK.test(av)) add("availability", "Disponibilidad", "Availability", SCORE_MAX.availability * 0.3, SCORE_MAX.availability, `no es entrega inmediata («${av}»)`, `not immediate delivery (“${av}”)`);
    else if (IN_STOCK.test(av)) add("availability", "Disponibilidad", "Availability", SCORE_MAX.availability, SCORE_MAX.availability, `la página dice que la tienen («${av}»)`, `the page says they have it (“${av}”)`);
    else add("availability", "Disponibilidad", "Availability", SCORE_MAX.availability * 0.5, SCORE_MAX.availability, `la página dice «${av}»: confírmalo`, `the page says “${av}”: confirm it`);

    // Ubicación: where the seller is, against where the piece is going. The USA counts as close: we receive there.
    const dest = deliveryCountry(l.huntId) || "Colombia";
    const ck = countryKey(l.country), dk = countryKey(dest);
    if (!ck) add("place", "Ubicación", "Location", SCORE_MAX.place * 0.2, SCORE_MAX.place, "no se sabe en qué país está", "the seller's country is not known");
    else if (ck === dk) add("place", "Ubicación", "Location", SCORE_MAX.place, SCORE_MAX.place, `está en ${l.country}, el país de entrega`, `it is in ${l.country}, the delivery country`);
    else if (ck === "usa") add("place", "Ubicación", "Location", SCORE_MAX.place * 0.8, SCORE_MAX.place, "está en Estados Unidos, donde recibimos y consolidamos", "it is in the United States, where we receive and consolidate");
    else add("place", "Ubicación", "Location", SCORE_MAX.place * 0.45, SCORE_MAX.place, `está en ${l.country}: suma transporte internacional y días`, `it is in ${l.country}: adds international freight and days`);

    // Contacto: can we write to them today?
    if (l.email) add("contact", "Contacto", "Contact", SCORE_MAX.contact, SCORE_MAX.contact, "tiene correo: se le puede escribir hoy", "has an email: we can write today");
    else if (l.phone) add("contact", "Contacto", "Contact", SCORE_MAX.contact * 0.7, SCORE_MAX.contact, "tiene teléfono, falta el correo", "has a phone, no email yet");
    else if (l.contactUrl) add("contact", "Contacto", "Contact", SCORE_MAX.contact * 0.4, SCORE_MAX.contact, "solo tiene formulario de contacto", "only a contact form");
    else add("contact", "Contacto", "Contact", 0, SCORE_MAX.contact, "no se vio cómo contactarlo", "no way to reach them was seen");

    // Tipo de vendedor: the closer to the manufacturer, the surer the origin.
    const kf = l.sellerKind === "MANUFACTURER" || l.sellerKind === "AUTHORIZED" ? 1 : l.sellerKind === "DISTRIBUTOR" ? 0.7 : l.sellerKind === "BROKER" || l.sellerKind === "MARKETPLACE" ? 0.4 : 0.3;
    add("kind", "Tipo de vendedor", "Kind of seller", SCORE_MAX.kind * kf, SCORE_MAX.kind,
      kf === 1 ? "es el fabricante o un distribuidor autorizado" : l.sellerKind === "DISTRIBUTOR" ? "es un distribuidor" : l.sellerKind === "BROKER" ? "revende excedentes u obsoletos: pide prueba del origen" : l.sellerKind === "MARKETPLACE" ? "es una tienda de varios vendedores: mira quién vende" : "no se sabe qué tipo de vendedor es",
      kf === 1 ? "it is the manufacturer or an authorized distributor" : l.sellerKind === "DISTRIBUTOR" ? "it is a distributor" : l.sellerKind === "BROKER" ? "resells surplus or obsolete parts: ask for proof of origin" : l.sellerKind === "MARKETPLACE" ? "it is a multi-seller store: check who sells" : "the kind of seller is not known");

    // Historia con nosotros: only for a seller that is already one of our suppliers and that the team rated.
    const k = known.get(l.id) ?? null;
    if (k && k.serious > 0) {
      // A supplier the team reported for lying or going silent loses the whole swing, whatever its average.
      add("history", "Historia con nosotros", "History with us", -HISTORY_SWING, HISTORY_SWING, `ya le compramos y el equipo reportó: ${k.reportsEs}`, `we already bought from them and the team reported: ${k.reportsEn}`);
    } else if (k && k.rep != null) {
      // The internal reputation (punctuality SOLU measured + the team's rating + reports) moves the score: 50 is neutral.
      const swing = Math.round(Math.max(-HISTORY_SWING, Math.min(HISTORY_SWING, ((k.rep - 50) / 50) * HISTORY_SWING)));
      const lv = repLevel(k.rep);
      add("history", "Historia con nosotros", "History with us", swing, HISTORY_SWING,
        `ya le compramos: su reputación interna es ${k.rep} de 100 (${lv.es.toLowerCase()})${k.arrivals ? `, con ${k.arrivals} llegada${k.arrivals === 1 ? "" : "s"} medida${k.arrivals === 1 ? "" : "s"}` : ""}${k.avg != null ? ` y ${scoreText(k.avg, true)} de 5 del equipo` : ""}`,
        `we already bought from them: its internal reputation is ${k.rep} of 100 (${lv.en.toLowerCase()})${k.arrivals ? `, with ${k.arrivals} measured arrival${k.arrivals === 1 ? "" : "s"}` : ""}${k.avg != null ? ` and ${scoreText(k.avg, false)} of 5 from the team` : ""}`);
    } else if (k && k.avg != null) {
      const swing = Math.max(-HISTORY_SWING, Math.min(HISTORY_SWING, (k.avg - 3) * (HISTORY_SWING / 2)));
      add("history", "Historia con nosotros", "History with us", swing, HISTORY_SWING,
        `ya le compramos: el equipo lo calificó ${scoreText(k.avg, true)} de 5 en ${k.count} compra${k.count === 1 ? "" : "s"}`,
        `we already bought from them: the team rated it ${scoreText(k.avg, false)} of 5 on ${k.count} purchase${k.count === 1 ? "" : "s"}`);
    }
    const total = Math.max(0, Math.min(100, parts.reduce((s, x) => s + x.points, 0)));
    out.set(l.id, { total, parts, known: k });
  }
  return out;
}

/** Which of these sellers are already suppliers of ours (saved as a source, or the same website), with the team's rating. */
export async function knownSuppliers(leads: { id: string; host: string; seller: string; supplierId?: string | null }[]): Promise<Map<string, KnownSupplier>> {
  const out = new Map<string, KnownSupplier>();
  if (!leads.length) return out;
  const hosts = [...new Set(leads.map((l) => l.host).filter(Boolean))];
  const names = [...new Set(leads.map((l) => l.seller))];
  const rows = await db.supplier.findMany({
    where: { OR: [{ id: { in: leads.map((l) => l.supplierId).filter((x): x is string => !!x) } }, ...hosts.map((h) => ({ website: { contains: h, mode: "insensitive" as const } })), { name: { in: names, mode: "insensitive" as const } }] },
    select: { id: true, name: true, website: true },
  });
  if (!rows.length) return out;
  const ratings = await ratingSummaries(rows.map((r) => r.id));
  const reps = await reputations(rows.map((r) => r.id));
  for (const l of leads) {
    const s = rows.find((r) => r.id === l.supplierId) ?? rows.find((r) => !!l.host && (r.website ?? "").toLowerCase().includes(l.host)) ?? rows.find((r) => r.name.toLowerCase() === l.seller.toLowerCase());
    if (!s) continue;
    const r = ratings.get(s.id);
    out.set(l.id, { id: s.id, name: s.name, avg: r?.avg ?? null, count: r?.count ?? 0, serious: r?.serious ?? 0, reportsEs: r && r.problems.length ? problemsText(r, true) : null, reportsEn: r && r.problems.length ? problemsText(r, false) : null, rep: reps.get(s.id)?.score ?? null, arrivals: reps.get(s.id)?.arrivals.measured ?? 0 });
  }
  return out;
}
