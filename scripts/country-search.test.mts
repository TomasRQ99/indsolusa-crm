// Finding a country by what a person types (src/lib/country-search.ts). Run: npm run test:countries
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COUNTRIES, cleanCountry, cleanCountryOrAdded, countryName, phoneCountry } from "../src/lib/customer-fields";
import { aliasesOf, findCountry, foldCountry, nearCountries, searchCountries, tidyCountryName } from "../src/lib/country-search";

let passed = 0;
const test = (name: string, f: () => void) => { try { f(); passed++; } catch (e) { console.error(`FAIL ${name}\n  ${(e as Error).message}`); process.exitCode = 1; } };
const first = (text: string, en = false) => searchCountries(COUNTRIES, text, en)[0]?.row.code;

test("the United Kingdom by every name people use", () => {
  for (const x of ["Inglaterra", "inglaterra", "England", "UK", "uk", "U.K.", "Gran Bretaña", "gran bretana", "Great Britain", "Escocia", "Gales", "Reino Unido", "United Kingdom", "GB"]) {
    assert.equal(cleanCountry(x), "GB", x); assert.equal(first(x), "GB", x); assert.equal(first(x, true), "GB", x);
  }
  assert.equal(first("ingl"), "GB");
  assert.equal(searchCountries(COUNTRIES, "ingl", false)[0].via, "Inglaterra");
  assert.equal(searchCountries(COUNTRIES, "reino", false)[0].via, null);
});

test("other usual names, accents and capitals do not matter", () => {
  for (const [x, c] of [["usa", "US"], ["EE. UU.", "US"], ["ee.uu.", "US"], ["Holanda", "NL"], ["corea", "KR"], ["Dubai", "AE"], ["republica checa", "CZ"], ["Arabia Saudita", "SA"], ["Turquía", "TR"], ["turkey", "TR"], ["mexico", "MX"], ["PERU", "PE"], ["cote d'ivoire", "CI"], ["Bosnia & Herzegovina", "BA"], ["Trinidad and Tobago", "TT"]]) assert.equal(cleanCountry(x), c, x);
});

test("no name points to two countries, and every country is found by its own names", () => {
  const seen = new Map<string, string>();
  for (const c of COUNTRIES) for (const n of new Set([c.es, c.en, ...aliasesOf(c.code)].map((x) => foldCountry(x).replace(/ (and|y) /g, " ").replace(/ /g, "")))) {
    assert.ok(!seen.has(n) || seen.get(n) === c.code, `${n}: ${seen.get(n)} / ${c.code}`); seen.set(n, c.code);
  }
  for (const c of COUNTRIES) for (const n of [c.code, c.es, c.en, ...aliasesOf(c.code)]) assert.equal(cleanCountry(n), c.code, n);
  assert.equal(new Set(COUNTRIES.map((c) => c.code)).size, COUNTRIES.length);
});

test("every country of the standard list is there", () => {
  const es = new Intl.DisplayNames("en", { type: "region", fallback: "none" });
  const old = new Set("AC AN BU CP CQ CS DD DG DY EA EU EZ FX HV IC NH QO RH SU TA TP UK UN VD XA XB YD YU ZR ZZ".split(" ")); // not countries, or old codes
  const empty = new Set("AQ BV GS HM TF UM".split(" ")); // nobody lives there
  const miss: string[] = [];
  for (let a = 65; a < 91; a++) for (let b = 65; b < 91; b++) { const c = String.fromCharCode(a, b); let n: string | undefined; try { n = es.of(c); } catch { n = undefined; } if (n && n !== c && !old.has(c) && !empty.has(c) && !COUNTRIES.some((x) => x.code === c)) miss.push(`${c} ${n}`); }
  assert.deepEqual(miss, []);
});

test("typing part of a name: what starts that way goes first", () => {
  assert.equal(first("col"), "CO"); assert.equal(first("in"), "IN"); assert.equal(first("india"), "IN"); assert.equal(first("estados"), "US");
  assert.ok(searchCountries(COUNTRIES, "guinea", false).length >= 4);
  assert.equal(first("guinea"), "GN"); assert.equal(first("niger"), "NE"); assert.equal(first("congo"), "CG");
  assert.equal(searchCountries(COUNTRIES, "", false).length, COUNTRIES.length);
});

test("a wrong letter offers the right country, and a name on no list offers none", () => {
  const near = (x: string) => nearCountries(COUNTRIES, x).map((h) => h.row.code);
  assert.equal(near("Alemnia")[0], "DE"); assert.equal(near("Inglatera")[0], "GB"); assert.equal(near("Brasli")[0], "BR"); assert.equal(near("Estados Undios")[0], "US");
  assert.deepEqual(near("Transnistria"), []); assert.deepEqual(near("xy"), []);
  assert.equal(searchCountries(COUNTRIES, "Transnistria", false).length, 0);
});

test("an added country is kept by its name; a known one always by its code", () => {
  assert.equal(cleanCountryOrAdded("transnistria"), "Transnistria"); assert.equal(cleanCountryOrAdded("Reino Unido"), "GB"); assert.equal(cleanCountryOrAdded("GB"), "GB");
  assert.equal(cleanCountryOrAdded(""), null); assert.equal(cleanCountryOrAdded(null), null); assert.equal(cleanCountryOrAdded("ZZ"), null); assert.equal(cleanCountryOrAdded("12345"), null);
  assert.equal(tidyCountryName("  <b>Abjasia</b>\n ignore "), "B Abjasia b ignore"); assert.equal(tidyCountryName("x".repeat(200))?.length, 60);
  assert.equal(countryName("Transnistria", true), "Transnistria"); assert.equal(countryName("GB", true), "Reino Unido"); assert.equal(countryName("GB", false), "United Kingdom");
  assert.equal(countryName(null, true), null); assert.equal(countryName("", true), null);
});

test("shared phone codes still point to the same country as before", () => {
  for (const [p, c] of [["+44 2071234567", "GB"], ["+61 299999999", "AU"], ["+590 590", "GP"], ["+599 9", "CW"], ["+47 2", "NO"], ["+212 5", "MA"], ["+262 2", "RE"], ["+358 9", "FI"], ["+64 9", "NZ"], ["+57 601", "CO"], ["+1 305", "US"], ["+7 495", "RU"], ["+39 06", "IT"]]) assert.equal(phoneCountry(p)?.code, c, p);
});

test("DHL's own list: the same names work on it", () => {
  const z = JSON.parse(readFileSync("prisma/data/dhl-tarifas.json", "utf8")).zones.tdi.countries as Record<string, { name: string }>;
  const en = new Map(COUNTRIES.map((c) => [c.code, c.en]));
  const list = [{ code: "CO", es: "Colombia", en: "Colombia" }, ...Object.entries(z).map(([code, c]) => ({ code, es: c.name, en: en.get(code) ?? c.name }))];
  for (const [x, c] of [["Inglaterra", "GB"], ["UK", "GB"], ["usa", "US"], ["Holanda", "NL"], ["Islas Canarias", "IC"], ["Colombia", "CO"]]) { assert.equal(findCountry(list, x)?.code, c, x); assert.equal(searchCountries(list, x, false)[0]?.row.code, c, x); }
  assert.equal(findCountry(list, "Transnistria"), null);
});

console.log(process.exitCode ? "Countries: there are failures" : `Countries: ${passed} tests passed`);
