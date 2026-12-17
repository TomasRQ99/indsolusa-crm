// Finding a country by what a person types (owner, 2026-12-17: "Inglaterra o UK no están en la lista"). The list had
// it, but only as "Reino Unido". Pure: safe in the browser (components/CountryPicker.tsx) and on the server.
//
// A country is stored by its two-letter code ("GB"). One that is on no list can be added by a person: it is stored
// by its NAME ("Somalilandia"), which every screen then shows as written.

export type CountryRow = { code: string; es: string; en: string };

/** Other names people use, besides the Spanish and the English name of the list. The first ones are shown as a hint. */
const ALIASES: Record<string, string[]> = {
  GB: ["Inglaterra", "England", "UK", "U.K.", "Gran Bretaña", "Great Britain", "Britain", "Escocia", "Scotland", "Gales", "Wales", "Irlanda del Norte", "Northern Ireland"],
  US: ["USA", "U.S.A.", "EE. UU.", "EEUU", "EUA", "E.U.A.", "United States of America", "Estados Unidos de América", "Norteamérica"],
  NL: ["Holanda", "Holland", "The Netherlands"],
  AE: ["Emiratos", "Dubái", "Abu Dabi", "Abu Dhabi", "EAU", "UAE", "U.A.E."],
  DE: ["Deutschland"],
  CN: ["República Popular China", "People's Republic of China", "PRC"],
  KR: ["Corea", "Korea", "República de Corea", "Republic of Korea", "Corea del Sud"],
  KP: ["República Popular Democrática de Corea", "DPRK"],
  CZ: ["República Checa", "Czech Republic"],
  SA: ["Arabia Saudita", "KSA"],
  QA: ["Katar"],
  BH: ["Bahrein", "Bahréin"],
  ZA: ["África del Sur", "Suráfrica"],
  CI: ["Ivory Coast", "Côte d'Ivoire"],
  MM: ["Birmania", "Burma"],
  SZ: ["Suazilandia", "Swaziland"],
  MK: ["Macedonia", "Macedonia del Norte"],
  TR: ["Türkiye"],
  RU: ["Federación Rusa", "Federación de Rusia", "Russian Federation"],
  VA: ["Vaticano", "Santa Sede", "Holy See"],
  CD: ["Congo Kinshasa", "Zaire", "DRC"],
  CG: ["Congo Brazzaville", "República del Congo", "Republic of the Congo"],
  TL: ["Timor Oriental", "East Timor"],
  CV: ["Cabo Verde"],
  BY: ["Belarús"],
  MD: ["Moldova"],
  MY: ["Malaysia"],
  MW: ["Malawi"],
  KE: ["Kenya"],
  KZ: ["Kazajstán"],
  LS: ["Lesotho"],
  SG: ["Singapore"],
  HK: ["Hongkong"],
  MO: ["Macau"],
  VN: ["Viet Nam"],
  IR: ["República Islámica de Irán"],
  DO: ["Dominicana", "Santo Domingo", "RD"],
  SX: ["San Martín (parte neerlandesa)", "Saint Martin", "St. Maarten"],
  FK: ["Falkland", "Falklands"],
  TC: ["Turks & Caicos"],
  KY: ["Caimán", "Gran Caimán", "Grand Cayman"],
  VI: ["Islas Vírgenes Americanas", "USVI"],
  VG: ["BVI"],
  IE: ["Eire", "República de Irlanda"],
  ES: ["Islas Canarias", "Canary Islands"],
  GR: ["Hellas"],
  MP: ["Saipán", "Saipan"],
  CH: ["Helvetia"],
};

/** "Ee. Uu." → "eeuu", "Côte d'Ivoire" → "cote d ivoire": no accents, no capitals, no dots. */
export const foldCountry = (v: string) => v.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\./g, "").replace(/&/g, " y ").replace(/[^a-z0-9]+/g, " ").trim();
const tight = (v: string) => foldCountry(v).replace(/ (and|y) /g, " ").replace(/ /g, "");

export const aliasesOf = (code: string): readonly string[] => ALIASES[code] ?? [];

/** The country a text names exactly: its code, its Spanish or English name, or another usual name. */
export function findCountry<T extends CountryRow>(list: readonly T[], text: unknown): T | null {
  const raw = String(text ?? "").trim();
  const f = tight(raw);
  if (!f) return null;
  if (/^[A-Za-z]{2}$/.test(raw)) { const c = list.find((x) => x.code === raw.toUpperCase()); if (c) return c; }
  return list.find((x) => tight(x.es) === f || tight(x.en) === f) ?? list.find((x) => aliasesOf(x.code).some((a) => tight(a) === f)) ?? null;
}

/** How many letters apart two words are, up to `max` (more than that returns max + 1). */
function apart(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return Math.min(prev[b.length], max + 1);
}

export type CountryHit<T extends CountryRow> = { row: T; via: string | null };

/** The countries that fit what is typed, best first. `via` = the other name that matched ("Inglaterra"), to say why a
 *  country with a different name is on the list. */
export function searchCountries<T extends CountryRow>(list: readonly T[], text: string, en: boolean): CountryHit<T>[] {
  const f = foldCountry(text);
  if (!f) return list.map((row) => ({ row, via: null }));
  const score = (name: string) => { const n = foldCountry(name); return n === f || tight(name) === tight(text) ? 0 : n.startsWith(f) ? 1 : n.split(" ").some((w) => w.startsWith(f)) || n.includes(` ${f}`) ? 2 : f.length > 2 && n.includes(f) ? 3 : 9; };
  const hits: { row: T; via: string | null; s: number }[] = [];
  for (const row of list) {
    const own = score(en ? row.en : row.es), other = score(en ? row.es : row.en);
    let best = own, via: string | null = null;
    if (other < best) { best = other; via = en ? row.es : row.en; }
    for (const a of aliasesOf(row.code)) { const s = score(a) || 0.5; if (s < best) { best = s; via = a; } }
    if (f.length === 2 && row.code.toLowerCase() === f && best > 1) { best = 1; via = row.code; }
    if (best < 9) hits.push({ row, via, s: best });
  }
  return hits.sort((a, b) => a.s - b.s).map(({ row, via }) => ({ row, via }));
}

/** When nothing fits: the countries written almost like that ("Alemnia" → Alemania). */
export function nearCountries<T extends CountryRow>(list: readonly T[], text: string): CountryHit<T>[] {
  const f = foldCountry(text);
  if (f.length < 4) return [];
  const max = f.length < 6 ? 1 : 2;
  const out: { row: T; via: string | null; d: number }[] = [];
  for (const row of list) {
    let d = max + 1, via: string | null = null;
    for (const [name, v] of [[row.es, null], [row.en, null], ...aliasesOf(row.code).filter((a) => a.length > 3).map((a) => [a, a] as const)] as [string, string | null][]) {
      const x = apart(f, foldCountry(name), max);
      if (x < d) { d = x; via = v; }
    }
    if (d <= max) out.push({ row, via, d });
  }
  return out.sort((a, b) => a.d - b.d).slice(0, 4).map(({ row, via }) => ({ row, via }));
}

/** A country written by a person, ready to keep: letters, spaces and the marks a name can carry, up to 60. Null when
 *  it is not a name (one or two letters, numbers only). */
export function tidyCountryName(v: unknown): string | null {
  const s = String(v ?? "").normalize("NFC").replace(/[^\p{L}\p{M}0-9 .,'’()&-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60).trim();
  return s.replace(/[^\p{L}]/gu, "").length >= 3 ? s[0].toLocaleUpperCase("es") + s.slice(1) : null;
}
