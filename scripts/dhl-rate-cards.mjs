// Builds the year's DHL rate file (prisma/data/dhl-tarifas-<year>.json) from the files DHL sends each December:
// one zip (or xlsx) per rate card, plus the customs agency tariff ("Tarifario Aduanas DHL Express <year> - NN Descuento.xlsx").
//
//   node scripts/dhl-rate-cards.mjs <folder with DHL's files> <year> [out.json]
//
// Nothing is typed by hand: every number comes out of DHL's sheets. The script stops with a message when a sheet
// does not look the way it expects (a new section, a price mechanism it cannot read, a table with a hole), so a
// change in DHL's format is noticed here and not in a quote. No third-party library: an .xlsx is a zip of XML.
//
// The only things DHL's files do not say are in OWNER below (decisions of the owner) and ACCOUNT_OF (which of our
// DHL accounts each rate card belongs to: the cards carry the rate code, not the account number).
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { inflateRawSync } from "node:zlib";

const [, , dir, yearArg, outArg] = process.argv;
if (!dir || !/^\d{4}$/.test(yearArg ?? "")) { console.error("Usage: node scripts/dhl-rate-cards.mjs <folder> <year> [out.json]"); process.exit(2); }
const year = Number(yearArg);
const out = outArg ?? path.join("prisma", "data", `dhl-tarifas-${year}.json`);
const fail = (m) => { console.error(`DHL rate cards: ${m}`); process.exit(1); };

// ---------- what DHL's files do not say ----------
/** Rate code (as printed at the foot of every sheet) → the account the calculator shows. The export and the 65 %
 *  import cards carry the same codes as in 2026. The 73 % import card and the domestic card share the base code
 *  COB01DARL and the same account terms (GoGreen Plus), so both are taken as account 102560094 — to confirm with DHL. */
const ACCOUNT_OF = [
  [/^CODZ00722\b/, "3236"],
  [/^CODZ0081F\b/, "4738"],
  [/COBZ00322\b/, "102560094"],
  [/COBZ00123\b/, "102560094"],
];
const OWNER = {
  /** Owner, 2026-12-03: "insurance should be a real number, not 0". The cards of 3236 and 4738 mark the value
   *  protection as exempt; the calculator charges the published rate on every account. */
  insuranceNote: "El tarifario de la cuenta lo marca exento; el dueño pidió el 2026-12-03 que el seguro salga con un valor real: se cobra la tarifa publicada.",
  /** Surcharges asked in plain sight, outside the optional list (owner, 2026-12-03), by their 2027 names. */
  highlighted: ["MERCANCIAS PELIGROSAS", "CANTIDADES EXCEPTUADAS (EQ)", "HIELO SECO UN1845", "BIENES DE CONSUMO ID8000", "BATERIAS DE ION DE LITIO (PI 966)", "BATERÍAS DE METAL DE LITIO (PI 969)", "ENTREGA EN AREA REMOTA", "RECOLECCIÓN EN AREA REMOTA", "ALTO RIESGO", "DESTINO RESTRINGIDO", "CORRECCIÓN DE DIRECCIÓN", "INGRESO MANUAL DE INFORMACIÓN", "PALLET NO APILABLE", "MANEJO ADICIONAL - EMPAQUE"],
};
/** DHL renamed these in 2027 (the descriptions say "Anteriormente conocido como…"; the rest by the same charge in
 *  the 2026 list): new name → the name it had. Lets a saved calculation and the fuel settings follow the rename. */
const RENAMED_FROM = {
  "MANEJO ADICIONAL - DIMENSIÓN": "PIEZA EXCEDIDA DE TAMAÑO",
  "MANEJO ADICIONAL - PESO": "NON-CONVEYABLE PIECE - WEIGHT",
  "MANEJO ADICIONAL - EMPAQUE": "NON-CONVEYABLE PIECE - IRREGULAR",
  "RECARGO POR COMBUSTIBLE": "CARGO ADICIONAL POR COMBUSTIBLE",
  "DECLARACIÓN MULTILÍNEA": "DECLARACIÓN CON PARTIDAS MIXTAS",
  "IMPORTACIÓN Y EXPORTACIÓN TEMPORALES": "IMPORTACIÓN Y EXPORTACIÓN TEMPORAL",
  "MANEJO DE REGISTRADOR DE DATOS ACTIVO": "REGISTRO DE DATOS ACTIVO",
  "GOGREEN PLUS - REDUCCIÓN DE CARBONO": "GOGREEN PLUS",
};
const NAMES = {
  oversize: "MANEJO ADICIONAL - DIMENSIÓN", overweight: "PIEZA CON SOBREPESO", nonConveyable: "MANEJO ADICIONAL - PESO",
  fuel: "RECARGO POR COMBUSTIBLE", saturday: "ENTREGA DÍA SÁBADO", goGreen: "GOGREEN PLUS - REDUCCIÓN DE CARBONO", insurance: "PROTECCIÓN DEL VALOR DEL ENVÍO",
  /** The calculator's own label for the per-kilo GoGreen charge an account agreed with DHL (the 73 % card): DHL
   *  gives it the same name as the published service, and the screen has to tell them apart. */
  goGreenReduced: "GOGREEN PLUS - REDUCCIÓN DE CARBONO (ACUERDO DE LA CUENTA)",
};

// ---------- zip and xlsx ----------
function unzip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) fail("a file is not a zip");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = new Map();
  for (let n = 0; n < count; n++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString("utf8");
    p += 46 + nlen + elen + clen;
    const start = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
    const raw = buf.subarray(start, start + csize);
    files.set(name, method === 0 ? Buffer.from(raw) : inflateRawSync(raw));
  }
  return files;
}
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unxml = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e) => (e[0] === "#" ? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e.toLowerCase()]));
const textOf = (xml) => [...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, "").matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unxml(m[1])).join("");
const col = (ref) => { let n = 0; for (const ch of /^[A-Z]+/.exec(ref)[0]) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };

/** Every sheet of a workbook as rows of trimmed strings (a missing cell is ""). */
function workbook(buf) {
  const z = unzip(buf);
  const shared = [...(z.get("xl/sharedStrings.xml")?.toString("utf8") ?? "").matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => textOf(m[1] ?? ""));
  const rels = Object.fromEntries([...z.get("xl/_rels/workbook.xml.rels").toString("utf8").matchAll(/<Relationship\b[^>]*>/g)].map((m) => [/\bId="([^"]+)"/.exec(m[0])[1], /\bTarget="([^"]+)"/.exec(m[0])[1]]));
  return [...z.get("xl/workbook.xml").toString("utf8").matchAll(/<sheet\b[^>]*>/g)].map((m) => {
    const name = unxml(/\bname="([^"]*)"/.exec(m[0])[1]);
    const xml = z.get(`xl/${rels[/\br:id="([^"]+)"/.exec(m[0])[1]].replace(/^\/?(xl\/)?/, "")}`).toString("utf8");
    const rows = [];
    for (const rm of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
      const cells = [];
      for (const cm of rm[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = /\br="([A-Z]+\d+)"/.exec(cm[1])?.[1], kind = /\bt="([^"]+)"/.exec(cm[1])?.[1], body = cm[2] ?? "";
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        if (ref) cells[col(ref)] = (kind === "s" ? shared[Number(v)] ?? "" : kind === "inlineStr" ? textOf(body) : v != null ? unxml(v) : "").replace(/\s+/g, " ").trim();
      }
      rows[Number(/\br="(\d+)"/.exec(rm[1])[1]) - 1] = Array.from(cells, (c) => c ?? "");
    }
    return { name, rows: Array.from(rows, (r) => r ?? []) };
  });
}

// ---------- reading DHL's sheets ----------
const n = (s) => { const x = Number(String(s).replace(/,/g, "")); if (!Number.isFinite(x) || String(s).trim() === "") fail(`not a number: «${s}»`); return x; };
const kgKey = (s) => n(s).toFixed(1);
const foot = (rows) => {
  const flat = rows.flat().filter(Boolean);
  const code = flat.find((c) => /^(Código de tarifa|PID code\/name):/.test(c))?.replace(/^[^:]+:\s*/, "");
  return { rateCode: code, ratecardAsOf: flat.find((c) => /^Ratecard as of:/.test(c))?.replace(/^[^:]+:\s*/, ""), version: flat.find((c) => /^TimeStamp\/Version:/.test(c))?.replace(/^[^:]+:\s*/, "") };
};

/** A rate sheet: envelope, documents, parcels, the adders and the premium lines. */
function rateSheet(rows, what) {
  const name = rows[2]?.[0] || fail(`${what}: no product name`);
  const t = { name, zoneLabels: null, envelope: null, documents: null, parcels: {}, adders: [], premium: {}, currency: null };
  let section = null, step = 0;
  for (const r of rows) {
    const a = r[0] ?? "";
    if (!a) continue;
    if (/^Sobre hasta 300 g/.test(a)) { section = "envelope"; continue; }
    if (/^Documentos hasta 2\.0 KG/.test(a)) { section = "documents"; t.documents = {}; continue; }
    if (/^Paquetes desde 0\.5 KG/.test(a)) { section = "parcels"; continue; }
    const add = /^Tarifa adicional por incremento ([\d.]+) KG desde/.exec(a);
    if (add) { section = "adders"; step = n(add[1]); continue; }
    if (a === "KG" || a === "Desde") {
      const labels = r.slice(2).filter(Boolean).map((z) => z.replace(/^Zona\s+/, ""));
      if (t.zoneLabels && t.zoneLabels.join() !== labels.join()) fail(`${what}: the zones change inside the sheet`);
      t.zoneLabels = labels; continue;
    }
    const prem = /^Premium (\d{1,2}:\d{2}): añada ([\d.,]+) USD/.exec(a);
    if (prem) { t.premium[prem[1]] = n(prem[2]); continue; }
    const cur = /Tarifas expresadas en (USD|COP)/.exec(a);
    if (cur) { t.currency = cur[1]; section = null; continue; }
    if (/^\d/.test(a) && section) {
      const values = r.slice(2, 2 + t.zoneLabels.length).map(n);
      if (values.length !== t.zoneLabels.length) fail(`${what}: row ${a} has ${values.length} prices for ${t.zoneLabels.length} zones`);
      if (section === "envelope") t.envelope = { maxKg: n(a), usd: values };
      else if (section === "documents") t.documents[kgKey(a)] = values;
      else if (section === "parcels") t.parcels[kgKey(a)] = values;
      else t.adders.push({ fromKg: n(a), toKg: n(r[1]), stepKg: step, usdPerStep: values });
      continue;
    }
    if (/^(TIME DEFINITE|DHL Express Colombia|Código de tarifa|PID code)/.test(a) || a === name) continue;
    fail(`${what}: a row the script does not know: «${a.slice(0, 80)}»`);
  }
  // The table must be whole: every weight step, rising prices, and rows that agree with the adders DHL prints.
  const keys = Object.keys(t.parcels).map(Number);
  const top = Math.max(...keys);
  const steps = t.adders.filter((x) => x.fromKg < top);
  for (let i = 1; i < keys.length; i++) {
    const from = keys[i - 1], to = keys[i];
    const band = steps.find((x) => to >= x.fromKg && to <= x.toKg);
    const want = band ? band.stepKg : 0.5;
    if (Math.abs(to - from - want) > 1e-9) fail(`${what}: the table jumps from ${from} to ${to} kg`);
    t.zoneLabels.forEach((z, k) => {
      const d = t.parcels[to.toFixed(1)][k] - t.parcels[from.toFixed(1)][k];
      if (d <= 0) fail(`${what}: zone ${z} does not rise at ${to} kg`);
      if (band && from >= 10 && Math.abs(d - band.usdPerStep[k]) > (t.currency === "COP" ? 1.01 : 0.011)) fail(`${what}: zone ${z} at ${to} kg rises ${d.toFixed(2)}, the adder says ${band.usdPerStep[k]}`);
    });
  }
  if (!t.currency) fail(`${what}: the sheet does not say its currency`);
  return t;
}

/** A zone sheet: "Country (XX) | zone" in four column groups, and the service areas of the countries split in two. */
function zoneSheet(rows, what) {
  const countries = {}, split = {}, areas = [];
  let inAreas = false;
  for (const r of rows) {
    if (r[0] === "País" && r[1] === "Area de servicio") { inAreas = true; continue; }
    if (inAreas) { const m = /^(.+?) \(([A-Z]{2})\) \*(\d+)$/.exec(r[0] ?? ""); if (m) areas.push({ code: m[2], mark: m[3], text: r[1] }); continue; }
    for (let c = 0; c + 1 < r.length; c += 3) {
      const m = /^(.+?) \(([A-Z]{2})\)(?: \*(\d+))?$/.exec(r[c] ?? "");
      if (!m || !/^\d+$/.test(r[c + 1] ?? "")) continue;
      if (m[3]) (split[m[2]] ??= { name: m[1], marks: {} }).marks[m[3]] = Number(r[c + 1]);
      else countries[m[2]] = { name: m[1], zone: Number(r[c + 1]) };
    }
  }
  if (!Object.keys(countries).length && !Object.keys(split).length) fail(`${what}: no countries found`);
  return { countries, split, areas };
}

/** A zone matrix: origin zone (rows) × destination zone (columns) → the letter of the rate zone. */
function matrixSheet(rows, what) {
  const h = rows.findIndex((r) => r.filter((c) => /^\d+$/.test(c)).length >= 3 && !r.some((c) => /^[A-H]$/.test(c)));
  if (h < 0) fail(`${what}: no header`);
  const cols = rows[h].map((c, i) => [c, i]).filter(([c]) => /^\d+$/.test(c));
  const m = {};
  for (const r of rows.slice(h + 1)) {
    const k = r.findIndex((c) => /^\d+$/.test(c));
    if (k < 0 || !r.some((c) => /^[A-H]$/.test(c))) continue;
    m[r[k]] = Object.fromEntries(cols.map(([z, i]) => [z, /^[A-H]$/.test(r[i] ?? "") ? r[i] : fail(`${what}: hole at ${r[k]}→${z}`)]));
  }
  if (Object.keys(m).length !== cols.length) fail(`${what}: ${Object.keys(m).length} rows for ${cols.length} columns`);
  return m;
}

/** How DHL words a price → the rule the calculator applies. Amount fields are in the list's currency. */
function calcOf(mech, net, what) {
  const cur = "(?:USD|COP)";
  let m;
  if (/exentos/i.test(net)) return { type: "exempt" };
  if (/consulte la página de DHL/i.test(net)) return { type: "manual" };
  if ((m = new RegExp(`^([\\d.,]+) ${cur} o ([\\d.]+)% del valor`).exec(net))) return { type: "greaterOfFixedOrPercentOfValue", fixedUsd: n(m[1]), percent: n(m[2]) };
  if ((m = new RegExp(`^([\\d.]+) % con un cargo mínimo de ([\\d.,]+) ${cur}$`).exec(net))) return { type: "percentWithMin", percent: n(m[1]), minUsd: n(m[2]) };
  if ((m = new RegExp(`^([\\d.,]+) ${cur} con un cargo mínimo de ([\\d.,]+) ${cur}$`).exec(net))) return { type: "perKgWithMin", usdPerKg: n(m[1]), minUsd: n(m[2]) };
  if ((m = new RegExp(`^([\\d.,]+) ${cur}, después de (\\d+) líneas$`).exec(net))) return { type: "perLineAfter", usdPerLine: n(m[1]), freeLines: Number(m[2]) };
  if ((m = new RegExp(`^([\\d.,]+) ${cur} por envío, ([\\d.,]+) ${cur} por kg/lb, después de (\\d+) días$`).exec(net))) return { type: "perDayAfterFreeDays", usdPerShipmentPerDay: n(m[1]), usdPerKgPerDay: n(m[2]), freeDays: Number(m[3]) };
  if ((m = /^([\d.]+)% descontados del cargo vigente$/.exec(net))) return { type: "percentOff", percent: n(m[1]) };
  if ((m = new RegExp(`^([\\d.,]+) ${cur}$`).exec(net))) {
    const usd = n(m[1]);
    if (/^precio por envío$/i.test(mech)) return { type: "perShipment", usd };
    if (/^precio por pieza$/i.test(mech)) return { type: "perPiece", usd };
    if (/100 flyers/i.test(mech)) return { type: "per100Flyers", usd };
    if (/reporte/i.test(mech)) return { type: "perReport", usd };
    if (/^rate per kg$/i.test(mech)) return { type: "perKg", usd };
  }
  return fail(`${what}: a price the script cannot read: «${mech}» · «${net}»`);
}

/** A services sheet: group titles, then rows name | description | | | mechanism | net charge | products. */
function servicesSheet(rows, what) {
  const items = [];
  let group = "";
  for (const r of rows.slice(3)) {
    const [name, description, , , mech, net, products] = [0, 1, 2, 3, 4, 5, 6].map((i) => r[i] ?? "");
    if (!name || name === "Nombre" || /^(Código de tarifa|PID code)/.test(name) || /^(Servicios y extra cargos|Los Servicios Opcionales)/.test(name)) continue;
    if (!description && !mech && !net) { group = name; continue; }
    if (/^Peso Volum/i.test(group)) { items.push({ group, name, description, value: mech }); continue; }
    items.push({ group, name, description, priceMechanism: mech, netCharge: net, appliesToProducts: products, calc: calcOf(mech, net, `${what} · ${name}`) });
  }
  return items;
}

/** The GoGreen Plus sheet: USD per kg from the region of origin to the region of destination. */
function goGreenSheet(rows, what) {
  const h = rows.findIndex((r) => r.includes("Asia") && r.includes("Europa"));
  if (h < 0) fail(`${what}: no table`);
  const cols = rows[h].map((c, i) => [c, i]).filter(([c]) => ["Asia", "Europa", "Américas", "Resto del mundo"].includes(c));
  const usdPerKg = {};
  for (const r of rows.slice(h + 1, h + 5)) { const k = r.find((c) => cols.some(([x]) => x === c)); usdPerKg[k] = Object.fromEntries(cols.map(([z, i]) => [z, n(r[i])])); }
  const regionOf = {};
  const start = rows.findIndex((r) => /^Países y territorios de origen/.test(r[0] ?? "")), end = rows.findIndex((r) => /^Países y territorios de destino/.test(r[0] ?? ""));
  const lists = (from, to) => { const o = {}; for (let i = from; i < to; i++) { const k = (rows[i][0] ?? "").replace(/:$/, ""); if (usdPerKg[k]) for (const m of (rows[i + 1]?.[0] ?? "").matchAll(/\(([A-Z]{2})\)(?:,|$)/g)) o[m[1]] = k; } return o; };
  Object.assign(regionOf, lists(start, end));
  const dest = lists(end, rows.length);
  if (JSON.stringify(regionOf) !== JSON.stringify(dest)) fail(`${what}: origin and destination regions differ`);
  if (Object.keys(usdPerKg).length !== 4 || Object.keys(regionOf).length < 200) fail(`${what}: table incomplete`);
  return { description: rows.find((r) => /^Al reservar un envío/.test(r[0] ?? ""))?.[0] ?? "", usdPerKg, regionOf };
}

// ---------- the files ----------
const all = readdirSync(dir).filter((f) => /\.(zip|xlsx)$/i.test(f) && !f.startsWith("~$")).sort();
const cards = [], sources = [];
let customsFile = null;
for (const f of all) {
  let buf = readFileSync(path.join(dir, f)), label = f.replace(/^part\d+-/, "");
  if (/\.zip$/i.test(f)) { const inner = [...unzip(buf)].find(([k]) => /\.xlsx$/i.test(k)); if (!inner) fail(`${f}: no xlsx inside`); label = inner[0]; buf = inner[1]; }
  const sheets = workbook(buf);
  if (sheets.some((s) => /Aduanas/i.test(s.name))) { customsFile = { label, sheets }; continue; }
  cards.push({ label, sheets });
  sources.push(label);
}
if (!customsFile) fail("the customs agency tariff is missing");
sources.push(customsFile.label);

const accounts = {}, zones = {};
let publishedUsd = null, publishedCop = null, goGreen = null, asOf = null;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const byName = (list) => Object.fromEntries(list.map((x) => [x.name, x]));

for (const card of cards) {
  const sheet = (re) => card.sheets.find((s) => re.test(s.name));
  const head = foot(card.sheets[0].rows);
  const acct = ACCOUNT_OF.find(([re]) => re.test(head.rateCode ?? ""))?.[1] ?? fail(`${card.label}: rate code «${head.rateCode}» is not in ACCOUNT_OF`);
  asOf ??= head.ratecardAsOf;
  const discounts = Object.fromEntries(sheet(/Descuentos/).rows.filter((r) => /^\d+ %$/.test(r[1] ?? "")).map((r) => [r[0], n(r[1].replace(" %", ""))]));
  const a = (accounts[acct] ??= { rateCodes: [], ratecardAsOf: head.ratecardAsOf, version: head.version, discountPercentAlreadyApplied: {}, products: {}, accountSurcharges: {} });
  a.rateCodes.push(head.rateCode);
  Object.assign(a.discountPercentAlreadyApplied, discounts);

  // The account's own terms (the first services sheet) and DHL's published lists (USD, and COP for domestic).
  const services = card.sheets.filter((s) => /SERVICIOS Y CARGOS/i.test(s.name)).map((s) => ({ title: s.rows[0]?.[0] ?? "", items: servicesSheet(s.rows, `${card.label} · ${s.name}`) }));
  const own = services.filter((s) => !/^PUBLISHED/i.test(s.title)).flatMap((s) => s.items);
  const lists = services.filter((s) => /^PUBLISHED/i.test(s.title));
  const usd = lists.find((s) => s.items.some((x) => /USD/.test(x.netCharge ?? "")))?.items ?? fail(`${card.label}: no published USD list`);
  const cop = lists.find((s) => s.items.some((x) => /COP/.test(x.netCharge ?? "")))?.items ?? fail(`${card.label}: no published COP list`);
  for (const [cur, list] of [["usd", usd], ["cop", cop]]) {
    const ref = cur === "usd" ? publishedUsd : publishedCop;
    if (!ref) { if (cur === "usd") publishedUsd = list; else publishedCop = list; continue; }
    // The cards print the same list; a card whose account pays the overweight piece also prints that row.
    const merged = [...ref];
    for (const x of list) { const old = merged.find((y) => y.name === x.name && y.group === x.group && y.netCharge === x.netCharge); if (!old) { if (merged.some((y) => y.name === x.name && y.group === x.group && x.name !== "PROCESAMIENTO DE ARANCELES E IMPUESTOS")) fail(`${card.label}: «${x.name}» has two prices across the cards`); merged.push(x); } }
    for (const y of ref) if (!list.some((x) => x.name === y.name && x.netCharge === y.netCharge) && y.name !== NAMES.overweight) fail(`${card.label}: «${y.name}» is missing from this card's list`);
    if (cur === "usd") publishedUsd = merged; else publishedCop = merged;
  }
  const gg = sheet(/Published GGP/);
  if (gg) { const g = goGreenSheet(gg.rows, `${card.label} · ${gg.name}`); if (goGreen && !same(goGreen, g)) fail("GoGreen Plus differs between cards"); goGreen = g; }

  const divisor = own.find((x) => /^PESO VOLUM/i.test(x.name))?.value;
  if (divisor !== "5,000") fail(`${card.label}: volumetric divisor is «${divisor}», the calculator has 5000`);
  const terms = {};
  for (const x of own) {
    if (/^Peso Volum/i.test(x.group)) continue;
    const domesticOnly = /^(MEDICAL EXPRESS \(domestic\), )?EXPRESS DOMESTIC$/.test(x.appliesToProducts ?? "");
    if (x.name === NAMES.insurance && x.calc.type === "exempt") { if (!domesticOnly) terms.shipmentValueProtection = { exempt: false, note: OWNER.insuranceNote }; }
    else if (x.name === NAMES.oversize && x.calc.type === "perPiece") terms.oversizePiece = { usdPerPiece: x.calc.usd };
    else if (x.name === NAMES.overweight && x.calc.type === "exempt") terms.overweightPiece = { exempt: true };
    else if (x.name === NAMES.overweight && x.calc.type === "percentOff") terms.overweightPiece = { exempt: false, percentOffPublished: x.calc.percent };
    else if (x.name === NAMES.goGreen && x.calc.type === "exempt") terms.goGreenPlus = { exempt: true };
    else if (x.name === NAMES.goGreen && x.calc.type === "perKg") terms.goGreenPlusCarbonReduced = { usdPerKg: x.calc.usd, optional: true };
    else fail(`${card.label}: an account term the script does not know: «${x.name}» · «${x.netCharge}»`);
  }
  terms.shipmentValueProtection ??= { exempt: false, note: "Aplica la tarifa publicada." };

  const put = (key, re, extra) => {
    const s = sheet(re);
    if (!s) return false;
    const t = rateSheet(s.rows, `${card.label} · ${s.name}`);
    const { currency, ...table } = t;
    const discount = Object.entries(discounts).find(([k]) => extra.discountOf.test(k))?.[1] ?? fail(`${card.label}: no discount for ${key}`);
    if (currency !== extra.currency) fail(`${card.label} · ${s.name}: prices in ${currency}, expected ${extra.currency}`);
    if (a.products[key]) fail(`account ${acct} has two ${key} rate cards`);
    a.products[key] = { name: table.name, zoning: extra.zoning, zoneBy: extra.zoneBy, currency, discountPercent: discount, rateCode: head.rateCode, ...(extra.more ?? {}), zoneLabels: table.zoneLabels, envelope: table.envelope, documents: table.documents, parcels: table.parcels, adders: table.adders, premium: table.premium, accountSurcharges: terms };
    return true;
  };
  put("EXPORT", /TD Exp WW/, { zoning: "tdi", zoneBy: "destination", currency: "USD", discountOf: /^EXPRESS WORLDWIDE$/ });
  put("IMPORT", /TD Imp WW/, { zoning: "tdi", zoneBy: "origin", currency: "USD", discountOf: /^IMPORT EXPRESS WORLDWIDE$/ });
  put("THIRD_COUNTRY", /TD 3rdCty WW/, { zoning: "thirdCountry", zoneBy: "originDestinationMatrix", currency: "USD", discountOf: /^3RD COUNTRY EXPRESS WORLDWIDE$/ });
  // Inside Colombia the table has a row every half kilo all the way up, so every weight goes up to the next half kilo.
  put("DOMESTIC", /TD Dom$/, { zoning: "domestic", zoneBy: "originDestinationMatrix", currency: "COP", discountOf: /^EXPRESS DOMESTIC$/, more: { halfKgStepsUpToKg: 99999 } });

  // Zones.
  for (const s of card.sheets.filter((x) => /Zones TDI (Export|Import)/.test(x.name))) {
    const z = zoneSheet(s.rows, `${card.label} · ${s.name}`);
    const countries = { ...z.countries };
    for (const [code, sp] of Object.entries(z.split)) {
      // "*2 Resto de …" is the country's zone; the other mark is the zone of the service areas it lists.
      const rest = z.areas.find((x) => x.code === code && /^Resto de /.test(x.text)) ?? fail(`${s.name}: ${code} has no «Resto de»`);
      const special = z.areas.filter((x) => x.code === code && x !== rest);
      const byArea = Object.fromEntries(special.flatMap((x) => [...x.text.matchAll(/\(([A-Z]{3})\)/g)].map((m) => [m[1], sp.marks[x.mark]])).sort(([p], [q]) => (p < q ? -1 : 1)));
      countries[code] = { name: sp.name, zone: sp.marks[rest.mark], zoneByServiceArea: byArea, note: `Zona ${[...new Set(Object.values(byArea))].join("/")} solo para las áreas de servicio ${special.map((x) => x.text).join("; ")}; ${rest.text} = Zona ${sp.marks[rest.mark]}.` };
    }
    const sorted = Object.fromEntries(Object.entries(countries).sort(([, p], [, q]) => p.name.localeCompare(q.name, "es")));
    if (zones.tdi && !same(zones.tdi.countries, sorted)) fail(`${card.label} · ${s.name}: the import and export zones are no longer the same table: the calculator keeps one`);
    zones.tdi = { description: `Zonas 1-${Math.max(...Object.values(sorted).map((c) => c.zone))} para EXPORT (por país destino) e IMPORT (por país origen). Idénticas en los tarifarios de exportación e importación.`, countries: sorted };
  }
  const z3 = sheet(/Zones TD 3rdCtry/), m3 = sheet(/Matrix TD 3rdCtry/);
  if (z3 && m3) { const z = zoneSheet(z3.rows, z3.name); zones.thirdCountry = { description: "Zonas 1-10 por país; la zona tarifaria (A-H) sale de matrix[zonaOrigen][zonaDestino].", countries: Object.fromEntries(Object.entries(z.countries).sort(([, p], [, q]) => p.name.localeCompare(q.name, "es"))), matrix: matrixSheet(m3.rows, m3.name) }; }
  const zd = sheet(/Zones TD Dom/), md = sheet(/Matrix TD Dom/);
  if (zd && md) {
    const z = zoneSheet(zd.rows, zd.name);
    const areas = {};
    for (const x of z.areas) { const m = /^(.+?) \(([A-Z]{2,3})\)$/.exec(x.text) ?? fail(`${zd.name}: «${x.text}»`); areas[m[2]] = { name: m[1], zone: z.split[x.code].marks[x.mark] }; }
    zones.domestic = { description: "Envíos dentro de Colombia: área de servicio → zona 1-9; la zona tarifaria (A-C) sale de matrix[zonaOrigen][zonaDestino]. «CO» es «Resto de Colombia».", country: "CO", areas, matrix: matrixSheet(md.rows, md.name) };
  }
}
const PRODUCTS = ["EXPORT", "IMPORT", "THIRD_COUNTRY", "DOMESTIC"];
for (const a of Object.values(accounts)) {
  delete a.rateCodes;
  a.products = Object.fromEntries(PRODUCTS.filter((k) => a.products[k]).map((k) => [k, a.products[k]]));
  a.discountPercentAlreadyApplied = Object.fromEntries(Object.entries(a.discountPercentAlreadyApplied).sort(([, p], [, q]) => q - p));
}

// ---------- DHL's published lists ----------
const strip = (list) => list.map(({ group, name, description, priceMechanism, netCharge, appliesToProducts, calc }) => ({ group, name, description, priceMechanism, netCharge, appliesToProducts, calc: calc.type === "perKg" ? { type: "perKgWithMin", usdPerKg: calc.usd, minUsd: 0 } : calc }));
publishedUsd = strip(publishedUsd); publishedCop = strip(publishedCop);
for (const x of [...publishedUsd, ...publishedCop]) if (["exempt", "percentOff"].includes(x.calc.type)) fail(`published list: «${x.name}» has an account term, not a price`);
if (!goGreen) fail("the GoGreen Plus sheet is missing");
publishedUsd.splice(2, 0, { group: "SERVICIOS", name: NAMES.goGreen, description: goGreen.description, priceMechanism: "rate per kg", netCharge: "USD por kg según la región de origen y la de destino", appliesToProducts: "Todos los productos", calc: { type: "perKgByRegion", usdPerKg: goGreen.usdPerKg, regionOf: goGreen.regionOf } });
const pub = byName(publishedUsd);
for (const k of ["oversize", "overweight", "nonConveyable", "fuel", "saturday", "insurance"]) if (!pub[NAMES[k]]) fail(`the published list has no «${NAMES[k]}»: DHL renamed it; update NAMES and RENAMED_FROM`);
for (const h of OWNER.highlighted) if (!pub[h]) fail(`highlighted surcharge «${h}» is not in the published list`);
for (const k of Object.keys(RENAMED_FROM)) if (!pub[k]) fail(`RENAMED_FROM names «${k}», which is not in the published list`);
// An account that pays a share of the published overweight charge: the amount, worked out once here.
for (const a of Object.values(accounts)) for (const p of Object.values(a.products)) {
  const ow = p.accountSurcharges.overweightPiece;
  if (ow?.percentOffPublished != null) {
    const list = p.currency === "COP" ? byName(publishedCop) : pub;
    const full = list[NAMES.overweight].calc.usd;
    p.accountSurcharges = { ...p.accountSurcharges, overweightPiece: { exempt: false, usdPerPiece: Math.round(full * (100 - ow.percentOffPublished)) / 100, note: `${ow.percentOffPublished}% de descuento sobre el cargo publicado de ${full.toFixed(2)}.` } };
  }
}
// The account's terms sit on each product (the import and the domestic card of one account differ); the account
// keeps a copy of its first product's, where the 2026 file had them.
for (const a of Object.values(accounts)) a.accountSurcharges = Object.values(a.products)[0].accountSurcharges;

// The limits the calculator applies, checked against DHL's own wording so a change is not missed.
const text = (name, list = publishedUsd) => byName(list)[name]?.description ?? "";
const must = (ok, what) => { if (!ok) fail(`DHL's wording changed (${what}): check the limits in this script`); };
must(/supera los 100 cm o el segundo lado más largo supera los 80 cm/.test(text(NAMES.oversize)), "oversize 100/80 cm");
must(/exceda de 70 kg/.test(text(NAMES.overweight)), "overweight 70 kg");
must(/peso real de entre 25 y 70 kg/.test(text(NAMES.nonConveyable)), "weight band 25–70 kg");
must(/hasta 300 kg o una pieza de hasta 30 kg/.test(text(NAMES.saturday)), "Saturday 300/30 kg");
const rateNote = cards.flatMap((c) => c.sheets).flatMap((s) => s.rows.flat()).find((c) => /no acepta envíos que superen/.test(c)) ?? "";
must(/superen los 3000 kg o que contengan piezas que superen los 1,000 kg o 300 cm/.test(rateNote), "3000 kg / 1000 kg / 300 cm");
const limits = {
  volumetricDivisorCm3PerKg: 5000, maxShipmentKg: 3000, maxPieceKg: 1000, maxPieceLengthCm: 300,
  oversizeAnyDimensionOverCm: 100, oversizeSecondDimensionOverCm: 80, overweightPieceOverKg: 70,
  nonConveyableWeightKg: { from: 25, to: 70 }, saturdayDelivery: { maxShipmentKg: 300, maxPieceKg: 30 },
};

// ---------- customs agency in Colombia ----------
const cr = customsFile.sheets[0].rows;
const discount = Number(/(\d+)\s*Descuento/i.exec(customsFile.label)?.[1] ?? fail("the customs tariff's file name does not say its discount (… - NN Descuento.xlsx)"));
const crow = (re) => cr.find((r) => re.test(r[0] ?? "")) ?? fail(`customs tariff: no row ${re}`);
const citem = (key, r, more) => ({ ...(r[2] ? { code: r[2] } : {}), key, name: r[0], description: r[3], mechanism: r[5], ...more, ...(r[9] ? { appliesTo: r[9] } : {}) });
const recon = cr.findIndex((r) => /^RECONOCIMIENTO DE MERCANCIAS/.test(r[0] ?? ""));
const perLine = cr[recon + 1];
must(/^VALOR POR LINEA/.test(perLine?.[3] ?? "") && /a partir de la sexta línea/.test(perLine[3]), "customs: per-line charge from the sixth line");
const op = crow(/^CARGOS POR OPERACION ADUANERA/), opm = /^(\d+)% sobre D&T o ([\d.,]+) COP Mínimo$/.exec(op[6]) ?? fail(`customs: «${op[6]}»`);
const bod = crow(/^BODEGAJES/), bodm = /^([\d.,]+) COP x día\+ ([\d.,]+) COP x kg x dia$/.exec(bod[6]) ?? fail(`customs: «${bod[6]}»`);
must(/a partir del cuarto día/.test(bod[3]), "customs: storage from the fourth day");
const ag = crow(/^SERVICIO DE AGENCIAMIENTO ADUANERO PARA IMPORTACIONES/), d24 = crow(/^SERVICIO DE AGENCIAMIENTO ADUANERO DHL24/);
const validity = cr.flat().find((c) => /^Tarifas vigentes desde/.test(c ?? "")) ?? "";
must(new RegExp(`1 Enero de ${year} hasta el 31 de Diciembre ${year}`).test(validity), `customs tariff validity (${validity})`);
const customsColombia = {
  import: [
    citem("agenciamientoDeposito", ag, { cop: n(ag[6]) }),
    citem("dhl24DescargueDirecto", d24, { cop: n(d24[6]) }),
    citem("reconocimientoBase", cr[recon], { cop: n(cr[recon][6]) }),
    { key: "reconocimientoPorLinea", name: "RECONOCIMIENTO DE MERCANCIAS - valor por línea", description: perLine[3], mechanism: perLine[5], cop: n(perLine[6]), freeLines: 5, appliesTo: perLine[9] },
    citem("procesoEnLinea", crow(/^PROCESO EN LINEA/), { cop: n(crow(/^PROCESO EN LINEA/)[6]) }),
    citem("operacionAduanera", op, { raw: op[6], percentOfDutiesAndTaxes: Number(opm[1]), minCop: n(opm[2]), onlyIfDutiesAndTaxesGreaterThanZero: true }),
    citem("bodegaje", bod, { raw: bod[6], copPerDay: n(bodm[1]), copPerKgPerDay: n(bodm[2]), chargedFromDay: 4 }),
    citem("parciales", crow(/^AGENCIAMIENTO ADUANERO PARA PARCIALES/), { cop: n(crow(/^AGENCIAMIENTO ADUANERO PARA PARCIALES/)[6]) }),
  ],
  export: [
    ["agenciamientoExportacion", /^SERVICIO DE AGENCIAMIENTO ADUANERO EXPORTACIONES: /],
    ["exportacionTemporalReexportacion", /^SERVICIO DE AGENCIAMIENTO ADUANERO EXPORTACIONES TEMPORALES/],
    ["certificadoOrigen", /^ELABORACION CERTIFICADOS DE ORIGEN/],
  ].map(([key, re]) => { const r = crow(re); if (r[7] !== "USD") fail(`customs: ${key} is not in USD`); return { key, name: r[0], description: r[3], mechanism: r[5], usd: n(r[6]) }; }),
  notes: cr.slice(cr.findIndex((r) => /^Otras características/.test(r[0] ?? "")) + 1).map((r) => r[0]).filter(Boolean),
  /** The tariff DHL sent for this year already has our discount inside: there is one level, and it is this one. */
  discountPercentAlreadyApplied: discount,
  agenciamientoDiscountTiers: { [discount]: { agenciamientoDepositoCop: n(ag[6]), dhl24DescargueDirectoCop: n(d24[6]) } },
};
for (const x of customsColombia.import) if (x.key !== "operacionAduanera" && x.key !== "bodegaje" && !Number.isFinite(x.cop)) fail(`customs: ${x.key} has no amount`);

// ---------- the file ----------
const order = ["3236", "4738", "102560094"];
const file = {
  meta: {
    title: `DHL Express Colombia - tarifas ${year} de Importsoluciones SAS`,
    // DHL's file names start with a customer number: it stays out of the repository.
    generatedFrom: sources.map((f) => f.replace(/^CO_\d+_/, "CO_…_")),
    generatedBy: "scripts/dhl-rate-cards.mjs",
    validFrom: `${year}-01-01`, validTo: `${year}-12-31`, ratecardAsOf: asOf, currency: "USD",
    notes: [
      "Las tablas de tarifas son NETAS: el descuento de la cuenta ya está aplicado. No volver a descontar.",
      "Tarifas en USD (las de envíos dentro de Colombia, producto DOMESTIC, en COP). No incluyen recargo por combustible, cargos aduaneros, impuestos ni protección de valor.",
      "usd/usdPerStep son arreglos alineados con zoneLabels. En el producto DOMESTIC y en publishedSurchargesCop los campos llamados usd, usdPerKg, minUsd y fixedUsd están en COP (misma forma que la lista en USD).",
      "accountSurcharges va en cada producto: los términos del tarifario de importación y los del nacional de una misma cuenta no son iguales.",
    ],
  },
  names: NAMES,
  renamedFrom: RENAMED_FROM,
  limits,
  accounts: Object.fromEntries(Object.entries(accounts).sort(([p], [q]) => order.indexOf(p) - order.indexOf(q))),
  zones: { tdi: zones.tdi ?? fail("no TDI zones"), thirdCountry: zones.thirdCountry ?? fail("no third-country zones"), ...(zones.domestic ? { domestic: zones.domestic } : {}) },
  publishedSurchargesUsd: publishedUsd,
  publishedSurchargesCop: publishedCop,
  variableSurcharges: {
    fuel: { description: "Recargo por combustible: % variable (DHL lo ajusta cada semana) sobre flete y recargos relacionados con el transporte. No está en los tarifarios; se consulta en mydhl.express.dhl y se digita.", defaultPercent: null },
    demand: { description: "Extracargo por demanda: USD por kg en temporadas definidas por DHL. Ver https://mydhl.express.dhl/co/es/ship/surcharges/demand-surcharge.html", defaultUsdPerKg: 0 },
  },
  customsColombia,
  highlightedSurcharges: OWNER.highlighted,
};
/** JSON with one key per line and each row of prices on one line, so a year-on-year diff reads row by row. */
function pretty(v, pad = "") {
  if (Array.isArray(v)) {
    if (v.every((x) => x === null || typeof x !== "object")) return JSON.stringify(v);
    return `[\n${v.map((x) => `${pad} ${pretty(x, `${pad} `)}`).join(",\n")}\n${pad}]`;
  }
  if (v && typeof v === "object") {
    const keys = Object.keys(v).filter((k) => v[k] !== undefined);
    if (!keys.length) return "{}";
    return `{\n${keys.map((k) => `${pad} ${JSON.stringify(k)}: ${pretty(v[k], `${pad} `)}`).join(",\n")}\n${pad}}`;
  }
  return JSON.stringify(v);
}
writeFileSync(out, `${pretty(file)}\n`, "utf8");

const count = (a) => Object.entries(a.products).map(([k, p]) => `${k} ${p.zoneLabels.length} zonas × ${Object.keys(p.parcels).length} pesos (${p.currency}, −${p.discountPercent} %)`).join("; ");
console.log(`DHL rate cards ${year} → ${out}`);
for (const [k, a] of Object.entries(file.accounts)) console.log(`  cuenta ${k}: ${count(a)}`);
console.log(`  zonas: ${Object.keys(file.zones.tdi.countries).length} países (importación/exportación), ${Object.keys(file.zones.thirdCountry.countries).length} (tercer país)${file.zones.domestic ? `, ${Object.keys(file.zones.domestic.areas).length} áreas de Colombia` : ""}`);
console.log(`  recargos publicados: ${publishedUsd.length} en USD, ${publishedCop.length} en COP · agencia de aduana con ${discount} % de descuento`);
