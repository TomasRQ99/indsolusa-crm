// Mi panorama: the rules without database (src/lib/panorama-rules.ts). Run: npm run test:panorama
import assert from "node:assert/strict";
import {
  PAN_FIRST, PAN_MAIL_ROWS, byCare, byDate, byNeed, evaluation, firstSteps, lightOf, panoramaDue, panoramaMail, readPanSettings, shortVerdict, teamMail, verdictOf, whenText,
  type PanArea, type PanItem, type PanTone, type Panorama,
} from "../src/lib/panorama-rules";

let passed = 0;
const test = (name: string, f: () => void) => { try { f(); passed++; } catch (e) { console.error(`FAIL ${name}\n  ${(e as Error).message}`); process.exitCode = 1; } };
const it = (key: string, tone: PanTone, n: number | null, who = "Cliente", text = "Texto."): PanItem => ({ key, tone, in: n, who, code: key.toUpperCase(), text, href: `/x/${key}` });
const area = (key: PanArea["key"], title: string, coming: PanItem[], care: PanItem[], have: string[] = ["algo"]): PanArea =>
  ({ key, title, light: lightOf([...care, ...coming]), verdict: verdictOf(care, coming, have.length > 0, true), have, coming, care, all: { label: `Ver ${title}`, href: `/${key}` } });
const pan = (areas: PanArea[], o: Partial<Panorama> = {}): Panorama => {
  const counts = { ok: 0, attn: 0, risk: 0 };
  for (const a of areas) counts[a.light]++;
  return { personId: "u1", person: "Ana Ruiz", day: "2026-12-18", dayText: "18 dic 2026", areas, first: firstSteps(areas), counts, empty: areas.every((a) => !a.have.length && !a.coming.length && !a.care.length), testData: false, ...o };
};
/** A moment given in Bogotá time (UTC-5). */
const bogota = (y: number, m: number, d: number, h: number, min = 0) => new Date(Date.UTC(y, m - 1, d, h + 5, min));

test("the colour of an area: red with a risk, amber with something to care for, green otherwise", () => {
  assert.equal(lightOf([]), "ok");
  assert.equal(lightOf([it("a", "info", null)]), "ok"); // a line that only informs never changes the colour
  assert.equal(lightOf([it("a", "info", null), it("b", "attn", -1)]), "attn");
  assert.equal(lightOf([it("b", "attn", -1), it("c", "risk", 3)]), "risk");
});

test("the area in one line", () => {
  assert.equal(verdictOf([it("a", "risk", -2), it("b", "attn", 1), it("c", "attn", 2)], [], true, true), "1 en riesgo y 2 por cuidar");
  assert.equal(verdictOf([it("a", "risk", -2)], [], true, true), "1 en riesgo");
  assert.equal(verdictOf([it("b", "attn", 1)], [it("x", "info", 2)], true, true), "1 por cuidar");
  assert.equal(verdictOf([it("a", "info", null)], [it("x", "info", 2)], true, true), "al día; 1 fecha viene en los próximos 7 días");
  assert.equal(verdictOf([], [it("x", "info", 2), it("y", "info", 3)], true, false), "on track; 2 dates are coming in the next 7 days");
  assert.equal(verdictOf([], [it("x", "attn", 2)], true, true), "1 por cuidar"); // a date that is coming can ask for care too
  assert.equal(verdictOf([], [], true, true), "al día");
  assert.equal(verdictOf([], [], false, true), "nada abierto");
});

test("order: what is coming by date, what to take care of by weight and then by date", () => {
  const coming = [it("c", "info", 5), it("a", "attn", 0), it("n", "info", null), it("b", "info", 2)].sort(byDate);
  assert.deepEqual(coming.map((x) => x.key), ["a", "b", "c", "n"]);
  const care = [it("info", "info", -9), it("attn-new", "attn", -1), it("risk-new", "risk", 2), it("attn-old", "attn", -8), it("risk-old", "risk", -4)].sort(byCare);
  assert.deepEqual(care.map((x) => x.key), ["risk-old", "risk-new", "attn-old", "attn-new", "info"]);
});

test("«Por dónde empezar»: risk first, then care, then the nearest date; at most five; never a line that only informs", () => {
  const areas = [
    area("needs", "Solicitudes", [it("n1", "attn", 3)], [it("n2", "info", null)]),
    area("quotes", "Cotizaciones", [it("q1", "info", 1)], [it("q2", "attn", -3)]),
    area("orders", "Órdenes de compra", [], [it("o1", "risk", -1), it("o2", "attn", -6)]),
    area("cash", "Cartera", [it("c1", "info", 0), it("c2", "info", 6), it("c3", "info", 7)], [it("c4", "risk", -10)]),
  ];
  const first = firstSteps(areas);
  assert.equal(first.length, PAN_FIRST);
  assert.deepEqual(first.map((x) => x.key), ["c4", "o1", "o2", "q2", "n1"]);
  assert.equal(first[0].area, "Cartera");
  assert.ok(!first.some((x) => x.key === "n2"));
  assert.deepEqual(firstSteps([area("tasks", "Tareas", [], [])]), []);
});

test("when: today, tomorrow, in days, days ago", () => {
  assert.equal(whenText(0, true), "hoy"); assert.equal(whenText(1, true), "mañana"); assert.equal(whenText(4, true), "en 4 días");
  assert.equal(whenText(-1, true), "ayer"); assert.equal(whenText(-3, true), "hace 3 días"); assert.equal(whenText(null, true), "");
  assert.equal(whenText(2, false), "in 2 days"); assert.equal(whenText(-5, false), "5 days ago");
});

test("the evaluation in one sentence", () => {
  assert.equal(evaluation({ ok: 7, attn: 0, risk: 0 }, true), "7 de 7 frentes al día");
  assert.equal(evaluation({ ok: 4, attn: 2, risk: 1 }, true), "4 de 7 frentes al día · 2 por cuidar · 1 con algo en riesgo");
  assert.equal(evaluation({ ok: 5, attn: 0, risk: 2 }, false), "5 of 7 areas on track · 2 with something at risk");
});

test("the email round: working days from 7 in the morning, company time", () => {
  assert.equal(panoramaDue(bogota(2026, 12, 18, 6, 59)), null); // Friday, too early
  assert.deepEqual(panoramaDue(bogota(2026, 12, 18, 7, 0)), { day: "2026-12-18", weekly: false });
  assert.deepEqual(panoramaDue(bogota(2026, 12, 18, 23, 30)), { day: "2026-12-18", weekly: false }); // still Friday in Bogotá, already Saturday in UTC
  assert.equal(panoramaDue(bogota(2026, 12, 19, 10)), null); // Saturday
  assert.equal(panoramaDue(bogota(2026, 12, 20, 10)), null); // Sunday
  assert.equal(panoramaDue(bogota(2026, 12, 25, 10)), null); // Christmas
});

test("the leader's email goes out on the first working day of the week, also when Monday is a holiday", () => {
  assert.deepEqual(panoramaDue(bogota(2026, 12, 14, 8)), { day: "2026-12-14", weekly: true }); // an ordinary Monday
  assert.deepEqual(panoramaDue(bogota(2026, 12, 15, 8)), { day: "2026-12-15", weekly: false });
  assert.equal(panoramaDue(bogota(2027, 1, 11, 8)), null); // Monday 11 Jan 2027: Epiphany moved to Monday
  assert.deepEqual(panoramaDue(bogota(2027, 1, 12, 8)), { day: "2027-01-12", weekly: true }); // so Tuesday opens the week
  assert.deepEqual(panoramaDue(bogota(2027, 1, 13, 8)), { day: "2027-01-13", weekly: false });
});

test("the switches: off until Gerencia turns them on, a damaged value never turns anything on by surprise", () => {
  assert.deepEqual(readPanSettings(null), { daily: false, weekly: false, off: [], roundBy: null, roundAt: null });
  assert.deepEqual(readPanSettings({ daily: true, off: ["a", "a", "", 3, "b"] }), { daily: true, weekly: false, off: ["a", "b"], roundBy: null, roundAt: null });
  assert.deepEqual(readPanSettings({ weekly: true, roundBy: " Ana ", roundAt: "2026-12-18T15:00:00.000Z" }), { daily: false, weekly: true, off: [], roundBy: "Ana", roundAt: "2026-12-18T15:00:00.000Z" });
  assert.deepEqual(readPanSettings({ daily: "sí", weekly: 1 }), { daily: false, weekly: false, off: [], roundBy: null, roundAt: null });
  assert.equal(readPanSettings({ roundBy: "", roundAt: "ayer" }).roundAt, null);
  assert.deepEqual(readPanSettings("x"), { daily: false, weekly: false, off: [], roundBy: null, roundAt: null });
});

const sample = () => pan([
  area("needs", "Solicitudes", [it("j1", "attn", 3, "Phoenix <Packaging>", "«Bomba»: el cliente la necesita para el lun 21 dic.")], []),
  area("quotes", "Cotizaciones", [], [it("q1", "attn", -2, "Acme & Co", "La vigencia de la oferta iba hasta el mié 16 dic.")]),
  area("orders", "Órdenes de compra", [], [it("o1", "risk", -1, "Beta", "Se prometió al cliente para el jue 17 dic.")]),
  area("cash", "Cartera", Array.from({ length: PAN_MAIL_ROWS + 3 }, (_, k) => it(`f${k}`, "info", k % 7, "Gamma", `Vence pronto ${k}.`)), []),
  area("credit", "Cupos", [], [], []),
  area("tasks", "Tareas", [], [it("t1", "info", null, "Llamar a compras", "No tiene fecha.")]),
  area("projects", "Proyectos", [], [], []),
]);

test("the person's email: evaluation, where to start, each area, and who else reads it", () => {
  const m = panoramaMail(sample(), { toName: "Ana Ruiz", lang: "ES", url: "https://solu.test", leaders: ["Luis Mora"] });
  assert.equal(m.subject, "SOLU: tu panorama de hoy (3 por cuidar, 10 fechas que vienen)");
  assert.match(m.text, /^Hola, Ana Ruiz\./);
  assert.match(m.text, /4 de 7 frentes al día · 2 por cuidar · 1 con algo en riesgo/);
  assert.match(m.text, /\[riesgo\] Órdenes de compra: 1 en riesgo/);
  assert.match(m.text, /POR DÓNDE EMPEZAR\n1\. Órdenes de compra: Beta · O1\. Se prometió al cliente para el jue 17 dic\. \(ayer\)/);
  assert.match(m.text, /Cada semana lo recibe también: Luis Mora\./);
  assert.match(m.text, /https:\/\/solu\.test\/mi-dia\/panorama$/);
  // an area with nothing on record is not listed in full, but it is in the evaluation
  assert.match(m.text, /\[al día\] Cupos: nada abierto/);
  assert.ok(!/\n\[al día\] Cupos\n/.test(m.text));
  // a long list is cut, and the rest stays one click away
  assert.match(m.text, /y 3 más: https:\/\/solu\.test\/cash/);
  assert.equal((m.text.match(/Vence pronto/g) ?? []).length, PAN_MAIL_ROWS + 2); // six in the area + two in «Por dónde empezar»
  // people's own words never break the HTML
  assert.ok(m.html.includes("Phoenix &lt;Packaging&gt;") && m.html.includes("Acme &amp; Co"));
  assert.ok(!m.html.includes("<Packaging>"));
  assert.ok(m.html.includes('href="https://solu.test/x/o1"'));
});

test("the person's email: no leader on record, weekly email off, test information, English", () => {
  const none = panoramaMail(sample(), { toName: "Ana", lang: "ES", url: null, leaders: [] });
  assert.match(none.text, /Nadie más lo recibe: SOLU no tiene un líder registrado para ti\./);
  assert.ok(!none.html.includes("<a ")); // without the address of SOLU there are no links, only text
  const off = panoramaMail(sample(), { toName: "Ana", lang: "ES", url: null, leaders: null });
  assert.ok(!/Cada semana|Nadie más/.test(off.text));
  const test1 = panoramaMail(pan(sample().areas, { testData: true }), { toName: "Ana", lang: "ES", url: null, leaders: null });
  assert.match(test1.text, /Incluye información de prueba porque el Modo prueba está encendido en Mi perfil\./);
  const en = panoramaMail(sample(), { toName: "Ana", lang: "EN", url: null, leaders: ["Luis Mora"] });
  assert.equal(en.subject, "SOLU: your outlook today (3 to take care of, 10 dates coming)");
  assert.match(en.text, /Every week it also goes to: Luis Mora\./);
  assert.match(en.text, /\(yesterday\)/);
});

test("shared by hand with the leader: it says who shares it and opens that person's panorama", () => {
  const m = panoramaMail(sample(), { toName: "Luis Mora", lang: "ES", url: "https://solu.test", sharedBy: "Ana Ruiz", leaders: null });
  assert.equal(m.subject, "SOLU: Ana Ruiz te comparte su panorama (3 por cuidar, 10 fechas que vienen)");
  assert.match(m.text, /Ana Ruiz te comparte su panorama/);
  assert.match(m.text, /https:\/\/solu\.test\/mi-dia\/panorama\?de=u1$/);
  assert.ok(!/Para dejar de recibir este correo/.test(m.text));
});

test("the leader's weekly email: one block per person, with where to start and the link to the full one", () => {
  const ana = sample();
  const beto = pan([area("tasks", "Tareas", [it("t9", "info", 2, "Enviar muestra", "Tiene fecha del dom 20 dic.")], [])], { personId: "u2", person: "Beto Díaz" });
  const m = teamMail([ana, beto], { toName: "Luis Mora", lang: "ES", url: "https://solu.test" });
  assert.equal(m.subject, "SOLU: panorama semanal de tu equipo (2 personas, 1 con algo en riesgo)");
  assert.match(m.text, /ANA RUIZ\n4 de 7 frentes al día/);
  assert.match(m.text, /Para conversar con Ana Ruiz esta semana\n1\. Órdenes de compra: Beta · O1\./);
  assert.match(m.text, /https:\/\/solu\.test\/mi-dia\/panorama\?de=u1/);
  assert.match(m.text, /BETO DÍAZ\n1 de 1 frentes al día/);
  assert.match(m.text, /https:\/\/solu\.test\/mi-dia\/panorama\?de=u2/);
  assert.match(m.text, /no para revisar lo que ya pasó/);
  const one = teamMail([beto], { toName: "Luis", lang: "EN", url: null });
  assert.equal(one.subject, "SOLU: Beto Díaz's weekly outlook");
});

test("the leader's table: the verdict in two or three words, and the person who needs more support first", () => {
  assert.equal(shortVerdict(area("orders", "Órdenes de compra", [it("x", "attn", 2)], [it("a", "risk", -2), it("b", "attn", 1)]), true), "1 en riesgo");
  assert.equal(shortVerdict(area("quotes", "Cotizaciones", [it("x", "attn", 2)], [it("b", "attn", 1)]), true), "2 por cuidar");
  assert.equal(shortVerdict(area("quotes", "Cotizaciones", [it("x", "attn", 2)], []), false), "1 need care");
  assert.equal(shortVerdict(area("tasks", "Tareas", [it("x", "info", 2)], []), true), "al día");
  assert.equal(shortVerdict(area("tasks", "Tareas", [], [], ["3 pendientes"]), false), "on track");
  assert.equal(shortVerdict(area("projects", "Proyectos", [], [], []), true), "nada abierto");
  const p = (person: string, risk: number, attn: number, empty = false) => ({ person, empty, counts: { ok: 7 - risk - attn, attn, risk } });
  const order = [p("Zoe", 0, 0, true), p("Ana", 0, 3), p("Beto", 2, 0), p("Carla", 0, 0), p("Dora", 2, 4), p("Eva", 0, 3)].sort(byNeed).map((x) => x.person);
  assert.deepEqual(order, ["Dora", "Beto", "Ana", "Eva", "Carla", "Zoe"]);
});

console.log(`${passed} checks of Mi panorama passed`);
