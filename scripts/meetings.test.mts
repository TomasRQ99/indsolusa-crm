// MI DÍA → Reuniones: the rules without database (src/lib/meeting-rules.ts) and the customer document
// (src/lib/meeting-deck.ts). Run: npm run test:meetings
import assert from "node:assert/strict";
import {
  AGENT_MAY_SET, ASSISTANT_NAME_MAX, assistantName, bogotaInputs, bogotaToUtc, cleanClientDoc, cleanHtml, cleanResult, clientDocFromForm, clientDocLeak, isJpeg, isOpenStatus,
  mayChangeMeeting, mayOpenMeeting, mayReadFeedback, readInvitation, seesAllMeetings, shownStatus, whenLabel, type ClientDoc,
} from "../src/lib/meeting-rules";
import { renderDeck } from "../src/lib/meeting-deck";
import { activityNotes, companyDomain, outsideMails, siteDomain } from "../src/lib/meeting-rules";
import { CRITERIA, CRITERIA_KEYS, MIN_SCORED, bandOf, cleanScore, scoreOf, scoreTrend, weakest } from "../src/lib/meeting-score";

let passed = 0;
const test = (name: string, f: () => void) => { try { f(); passed++; } catch (e) { console.error(`FAIL ${name}\n  ${(e as Error).message}`); process.exitCode = 1; } };

const LINK = "https://teams.microsoft.com/meet/2793589093471234?p=AbCdEfGh123";

test("the Teams link is found inside a whole invitation, and the short form never shows the passcode", () => {
  const inv = readInvitation(`Reunión de Microsoft Teams\n¿Necesita ayuda?\nUnirse: ${LINK}\nId. de reunión: 279 358 909 347 12\nCódigo de acceso: xY9zz`);
  assert.ok(inv);
  assert.equal(inv!.link, LINK);
  assert.equal(inv!.hint, "teams.microsoft.com · …1234");
  assert.ok(!inv!.hint.includes("AbCd"));
  assert.equal(readInvitation(`${LINK}.`)!.link, LINK); // the full stop of a sentence is not part of it
  assert.ok(readInvitation("https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0?context=%7b%7d"));
  assert.ok(readInvitation("https://teams.live.com/meet/9387654321234?p=zz"));
});

test("a link wrapped by Outlook is opened", () => {
  const wrapped = `https://nam12.safelinks.protection.outlook.com/?url=${encodeURIComponent(LINK)}&data=05%7C02&reserved=0`;
  assert.equal(readInvitation(wrapped)!.link, LINK);
});

test("anything that is not a Teams meeting link is refused", () => {
  // The last ones hide a Teams address inside another site's address: the whole thing is one link, and it is not Teams.
  for (const x of ["", "hola, nos vemos a las 3", "https://zoom.us/j/123456789", "http://teams.microsoft.com/meet/123456789?p=a", "https://teams.microsoft.com/v2/", "https://teams.microsoft.com.evil.example/meet/123456789",
    "javascript:alert(1)", "https://nam12.safelinks.protection.outlook.com/?url=https%3A%2F%2Fevil.example%2Fmeet%2F1234567", "https://evil.example/?u=https://teams.microsoft.com/meet/123456789", "https://evil.example/teams.microsoft.com/meet/123456789"]) {
    assert.equal(readInvitation(x), null, x);
  }
});

test("the assistant's name always says it takes notes, and fits the note taker's limit", () => {
  assert.equal(assistantName("Tomás Rodríguez", "es"), "Asistente de notas de Tomás Rodríguez");
  assert.equal(assistantName("Tomás Rodríguez", "en"), "Notetaker for Tomás Rodríguez");
  const long = assistantName("María Fernanda de los Ángeles Rodríguez Quintero", "es");
  assert.ok(long.length <= ASSISTANT_NAME_MAX, long);
  assert.equal(long, "Asistente de notas de María Fernanda"); // whole words only, and no loose "de los" at the end
  assert.equal(assistantName('Ana "la jefa" <b>Ruiz</b> 😀', "es"), "Asistente de notas de Ana la jefa bRuizb"); // marks are dropped, letters stay
  for (const n of ["A", "Ana", "Juan Pérez", "X".repeat(80)]) for (const l of ["es", "en"]) { const s = assistantName(n, l); assert.ok(s.length <= ASSISTANT_NAME_MAX && /notas|Notetaker/.test(s), s); }
});

test("who sees what", () => {
  const owner = { id: "u1", role: "NEGOCIADOR_COMERCIAL" }, other = { id: "u2", role: "NEGOCIADOR_COMERCIAL" }, boss = { id: "u3", role: "GERENCIA" }, dir = { id: "u4", role: "DIRECTOR_COMERCIAL" }, fin = { id: "u5", role: "FINANZAS" };
  const m = { ownerId: "u1" };
  assert.ok(mayOpenMeeting(owner, m) && mayOpenMeeting(boss, m) && mayOpenMeeting(dir, m));
  assert.ok(!mayOpenMeeting(other, m) && !mayOpenMeeting(fin, m));
  // The feedback on how a person talks is theirs alone: not even Management reads it.
  assert.ok(mayReadFeedback(owner, m));
  for (const u of [other, boss, dir, fin]) assert.ok(!mayReadFeedback(u, m));
  assert.ok(mayChangeMeeting(owner, m) && mayChangeMeeting(boss, m) && !mayChangeMeeting(dir, m) && !mayChangeMeeting(other, m));
  assert.ok(seesAllMeetings(boss) && seesAllMeetings(dir) && !seesAllMeetings(owner) && !seesAllMeetings(fin));
});

test("a meeting nobody picked up long after its start reads as not taken", () => {
  const now = new Date("2026-12-22T20:00:00Z");
  assert.equal(shownStatus({ status: "WAITING", startsAt: new Date("2026-12-22T19:30:00Z") }, now), "WAITING");
  assert.equal(shownStatus({ status: "WAITING", startsAt: new Date("2026-12-22T17:30:00Z") }, now), "MISSED");
  assert.equal(shownStatus({ status: "CLAIMED", startsAt: new Date("2026-12-22T17:30:00Z") }, now), "MISSED");
  assert.equal(shownStatus({ status: "WRITING", startsAt: new Date("2026-12-22T15:00:00Z") }, now), "WRITING"); // a long meeting is still a meeting
  assert.equal(shownStatus({ status: "whatever", startsAt: now }, now), "PROBLEM");
  assert.ok(isOpenStatus("LOBBY") && !isOpenStatus("DONE") && !isOpenStatus("MISSED"));
});

test("a finished or cancelled meeting never moves again", () => {
  for (const s of ["DONE", "PROBLEM", "CANCELLED", "MISSED"]) assert.equal(AGENT_MAY_SET[s], undefined, s);
  for (const [from, to] of Object.entries(AGENT_MAY_SET)) for (const s of to) assert.ok(!["DONE", "CANCELLED", "MISSED", "WAITING"].includes(s), `${from} → ${s}`); // "Lista" only by handing in the result
});

test("Colombia time in, the instant out, and back", () => {
  const at = bogotaToUtc("2026-12-22", "14:30")!;
  assert.equal(at.toISOString(), "2026-12-22T19:30:00.000Z");
  assert.deepEqual(bogotaInputs(at), { day: "2026-12-22", time: "14:30" });
  assert.equal(bogotaToUtc("2026-12-31", "22:15")!.toISOString(), "2027-01-01T03:15:00.000Z"); // late evening is already tomorrow in UTC
  assert.deepEqual(bogotaInputs(new Date("2027-01-01T03:15:00.000Z")), { day: "2026-12-31", time: "22:15" });
  for (const [d, t] of [["2026-02-30", "10:00"], ["2026-13-01", "10:00"], ["2026-12-22", "24:00"], ["2026-12-22", "10:60"], ["22/12/2026", "10:00"], ["2026-12-22", "3pm"], ["", ""]]) assert.equal(bogotaToUtc(d, t), null, `${d} ${t}`);
  assert.match(whenLabel(at, true), /22.*dic.*2:30/);
  assert.match(whenLabel(at, false), /Dec 22.*2:30/);
});

test("what the assistant writes is stored as plain structure only", () => {
  const dirty = `<h2 onclick="x()">Resumen</h2><p class="meta evil" style="color:red">Hola <b>mundo</b> & <a href="https://evil.example">clic</a></p><script>alert(1)</script><img src=x onerror=alert(1)><iframe src="x"></iframe><table><tr><td class="num">1 < 2</td></tr></table><style>p{}</style><svg><script>1</script></svg>`;
  const clean = cleanHtml(dirty);
  assert.equal(clean, `<h2>Resumen</h2><p class="meta">Hola <b>mundo</b> &amp; clic</p><table><tr><td class="num">1 &lt; 2</td></tr></table>`);
  for (const bad of ["<script", "onclick", "onerror", "href", "style", "<img", "<iframe", "<svg", "<a"]) assert.ok(!clean.includes(bad), bad);
  assert.equal(cleanHtml(cleanHtml(dirty)), clean); // cleaning twice changes nothing
  assert.equal(cleanHtml("<scr<script>ipt>alert(1)</scr</script>ipt>").includes("<script"), false);
  assert.equal(cleanHtml(null), "");
  assert.equal(cleanHtml("a &amp; b &lt; c &#39; d"), "a &amp; b &lt; c &#39; d"); // what is already written safely stays as it is
});

const DOC = {
  antetitulo: "Lo que conversamos", titulo: "Repuestos a tiempo para su planta de envasado", cliente: "Planta Demo",
  entendimos: { titulo: "Así vemos hoy su operación", puntos: [{ etiqueta: "Líneas de envasado", valor: "3", texto: "Trabajan tres turnos." }, { etiqueta: "", valor: "", texto: "" }] },
  retos: [{ titulo: "Paradas por repuestos", texto: "Una parada cuesta cerca de USD 4,000 por hora." }],
  apoyo: [{ titulo: "Localizar la pieza exacta", texto: "Con el fabricante o un distribuidor autorizado." }],
  ganan: [{ titulo: "Un solo interlocutor", texto: "Una persona responde por la pieza." }],
  plan: [{ paso: "Enviar la lista de repuestos críticos", texto: "", quien: "USTEDES", cuando: "viernes 26" }, { paso: "Revisar la lista", texto: "", quien: "OTRO", cuando: "" }, { paso: "", texto: "sin paso", quien: "NOSOTROS", cuando: "" }],
  notas: ["Cifras compartidas en la reunión.", "", "  "], cierre: "¿Empezamos por la línea 2?",
};

test("the customer document is cut to its shape: empty rows go, unknown sides become ours, no title = no document", () => {
  const d = cleanClientDoc(DOC)!;
  assert.equal(d.entendimos.puntos.length, 1);
  assert.equal(d.plan.length, 2);
  assert.equal(d.plan[1].quien, "NOSOTROS");
  assert.deepEqual(d.notas, ["Cifras compartidas en la reunión."]);
  assert.equal(cleanClientDoc({ ...DOC, titulo: "   " }), null);
  assert.equal(cleanClientDoc(null), null);
  assert.equal(cleanClientDoc("texto"), null);
  const big = cleanClientDoc({ ...DOC, titulo: "T".repeat(500), retos: Array.from({ length: 30 }, () => ({ titulo: "x".repeat(500), texto: "y".repeat(5000) })) })!;
  assert.equal(big.titulo.length, 110);
  assert.equal(big.retos.length, 4);
  assert.ok(big.retos[0].titulo.length === 90 && big.retos[0].texto.length === 320);
});

test("the form of the correction screen gives the same document back", () => {
  const d = cleanClientDoc(DOC)!;
  const fields = new Map<string, string>([["antetitulo", d.antetitulo], ["titulo", d.titulo], ["cliente", d.cliente], ["cierre", d.cierre], ["entendimos.titulo", d.entendimos.titulo]]);
  d.entendimos.puntos.forEach((p, i) => { fields.set(`puntos.${i}.etiqueta`, p.etiqueta); fields.set(`puntos.${i}.valor`, p.valor); fields.set(`puntos.${i}.texto`, p.texto); });
  for (const k of ["retos", "apoyo", "ganan"] as const) d[k].forEach((p, i) => { fields.set(`${k}.${i}.titulo`, p.titulo); fields.set(`${k}.${i}.texto`, p.texto); });
  d.plan.forEach((p, i) => { fields.set(`plan.${i}.paso`, p.paso); fields.set(`plan.${i}.texto`, p.texto); fields.set(`plan.${i}.quien`, p.quien); fields.set(`plan.${i}.cuando`, p.cuando); });
  d.notas.forEach((n, i) => fields.set(`notas.${i}`, n));
  assert.deepEqual(clientDocFromForm((k) => fields.get(k) ?? ""), d);
  assert.equal(clientDocFromForm(() => ""), null);
});

test("an internal word or one of our suppliers' names stops the customer document", () => {
  const d = cleanClientDoc(DOC)!;
  assert.equal(clientDocLeak(d, ["Rodamientos del Norte Inc"]), null);
  assert.equal(clientDocLeak({ ...d, cierre: "Con un margen del 22 % nos alcanza." }), "margen");
  assert.equal(clientDocLeak({ ...d, notas: ["Eságara mínima 20 %"] })?.toLowerCase(), "eságara");
  assert.equal(clientDocLeak({ ...d, apoyo: [{ titulo: "Compramos a RODAMIENTOS DEL NORTE INC", texto: "" }] }, ["Rodamientos del Norte Inc"]), "Rodamientos del Norte Inc");
  assert.equal(clientDocLeak(d, ["SKF", "  ", "Abc"]), null); // a very short name would stop honest words: it is not looked for
});

test("everything else the assistant sends is cut to the known shape", () => {
  const r = cleanResult({
    verificar: ["Confirmar la cifra", 7, "", "x".repeat(900)],
    correo: { asunto: "Gracias por su tiempo", antes: "Hola", despues: "Un saludo,", para: ["ana@planta.com", "no es correo", "a b@c.com", "<x@y.com>"], cc: "nadie" },
    dolores: [{ nombre: "Paradas de línea", fuerza: "FUERTE", cita: "Se nos paró dos días", quien: "Ana", minuto: "00:12:40", costo: "USD 4,000/h", pregunta: "¿Cada cuánto pasa?" }, { nombre: "", fuerza: "FUERTE" }, { nombre: "Otro", fuerza: "ENORME" }, "texto"],
    compromisos: [{ accion: "Enviar la lista", responsable: "Ana", lado: "USTEDES", fecha: "viernes" }, { accion: "" }],
    pantallas: [{ n: 1, hora: "00:00:14", quien: "", titulo: "Diapositiva", descripcion: "Tres pasos" }, { n: -3, titulo: "x" }, { n: "dos", titulo: "x" }, { n: 5000, titulo: "x" }],
    cliente: DOC, extra: "<script>",
  });
  assert.equal(r.verificar.length, 3);
  assert.equal(r.verificar[2].length, 500);
  assert.deepEqual(r.correo!.para, ["ana@planta.com"]);
  assert.deepEqual(r.correo!.cc, []);
  assert.equal(r.dolores.length, 2);
  assert.equal(r.dolores[1].fuerza, "POR_CONFIRMAR");
  assert.equal(r.compromisos.length, 1);
  assert.deepEqual(r.pantallas.map((p) => p.n), [1]);
  assert.equal(r.cliente!.cliente, "Planta Demo");
  assert.ok(!("extra" in r));
  const empty = cleanResult(undefined);
  assert.deepEqual(empty, { verificar: [], correo: null, dolores: [], compromisos: [], pantallas: [], cliente: null, calificacion: null });
  assert.deepEqual(cleanResult("x"), empty);
});

test("only a JPEG counts as a picture", () => {
  assert.ok(isJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0])));
  assert.ok(!isJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0]))); // PNG
  assert.ok(!isJpeg(new TextEncoder().encode("<svg onload=alert(1)>")));
  assert.ok(!isJpeg(new Uint8Array([0xff, 0xd8])));
});

const frame = { lang: "es" as const, seller: "USA", date: new Date("2026-12-22T19:30:00Z"), ownerName: "Tomás Rodríguez", ownerEmail: "tomas@example.com", draft: true, logo: "/brand/industry-solutions.png" };

test("the customer document: its pages, the customer's words, our brand, and nothing that runs", () => {
  const d = cleanClientDoc(DOC)!;
  const html = renderDeck(d, frame);
  assert.equal((html.match(/<section class="slide/g) ?? []).length, 7);
  for (const x of ["Repuestos a tiempo para su planta de envasado", "Planta Demo", "Lo que entendimos", "USD 4,000 por hora", "Localizar la pieza exacta", "Un solo interlocutor", "Enviar la lista de repuestos críticos", "viernes 26", "¿Empezamos por la línea 2?", "22 de diciembre de 2026", "Tomás Rodríguez", "INDSOLUSA", "Coordinar el envío", "Por definir"]) assert.ok(html.includes(x), x);
  assert.ok(html.includes("Borrador escrito por el asistente")); // told on screen while nobody has reviewed it
  assert.ok(html.includes("@page{size:960px 540px"));
  assert.ok(!renderDeck(d, { ...frame, draft: false }).includes("Borrador escrito por el asistente"));
  // A page with little in it is left out rather than shown empty.
  const thin = cleanClientDoc({ titulo: "Solo el título", cliente: "Planta Demo" })!;
  assert.equal((renderDeck(thin, frame).match(/<section class="slide/g) ?? []).length, 3);
  // Text that came from a meeting is shown as text, whatever it looks like.
  const evil = cleanClientDoc({ ...DOC, titulo: `<img src=x onerror=alert(1)>`, cliente: `"><script>alert(1)</script>`, cierre: "</section><script>x</script>" })!;
  const out = renderDeck(evil, frame);
  assert.ok(!/<script>(alert|x)/.test(out) && !out.includes("<img src=x"));
  assert.ok(out.includes("&lt;img src=x onerror=alert(1)&gt;"));
});

test("the customer document in English and for the Colombian company", () => {
  const d = cleanClientDoc(DOC)!;
  const en = renderDeck(d, { ...frame, lang: "en" });
  for (const x of ["What we understood", "How we can", "Next steps", "Prepared by", "December 22, 2026", "Print / save PDF", "To be defined"]) assert.ok(en.includes(x), x);
  const co = renderDeck(d, { ...frame, seller: "CO" });
  assert.ok(co.includes("IMPORTSOLUCIONES") && co.includes("Comprar e importar") && !co.includes("INDSOLUSA"));
  assert.ok(!co.includes("industry-solutions.png")); // the US logo is not put on the Colombian company's document
});


// ---- the meeting's score (Sandler, Carnegie, efficiency)
const all = (nivel: string, tipo = "CLIENTE") => ({ tipo, criterios: CRITERIA_KEYS.map((clave) => ({ clave, nivel, evidencia: "min 3: dijo algo", minuto: "00:03:00", mejor: "" })), fortalezas: [], recomendaciones: [] });

test("the score has 19 points with unique keys, 7 Sandler, 7 Carnegie, 5 efficiency", () => {
  assert.equal(CRITERIA.length, 19);
  assert.equal(new Set(CRITERIA_KEYS).size, 19);
  assert.deepEqual(["SANDLER", "CARNEGIE", "EFICIENCIA"].map((b) => CRITERIA.filter((c) => c.block === b).length), [7, 7, 5]);
  for (const c of CRITERIA) for (const x of [c.label, c.good, c.tip, c.drill]) assert.ok(x.es && x.en, c.key);
});

test("all achieved gives 100, all missing gives 0, and the levels in between are proportional", () => {
  assert.equal(scoreOf(cleanScore(all("3"))).total, 100);
  assert.equal(scoreOf(cleanScore(all("0"))).total, 0);
  const two = scoreOf(cleanScore(all("2")));
  assert.equal(two.total, 67);
  assert.deepEqual(two.blocks, { SANDLER: 67, CARNEGIE: 67, EFICIENCIA: 67 });
});

test("the blocks are weighted 40/30/30 with a customer", () => {
  const v = all("3");
  for (const x of v.criterios) if (CRITERIA.find((c) => c.key === x.clave)!.block === "SANDLER") x.nivel = "0";
  const n = scoreOf(cleanScore(v));
  assert.deepEqual(n.blocks, { SANDLER: 0, CARNEGIE: 100, EFICIENCIA: 100 });
  assert.equal(n.total, 60);
});

test("Sandler does not count in a meeting with a supplier or an internal one: Carnegie 40, efficiency 60", () => {
  const v = all("3", "PROVEEDOR");
  for (const x of v.criterios) if (CRITERIA.find((c) => c.key === x.clave)!.block === "EFICIENCIA") x.nivel = "0";
  const s = cleanScore(v)!;
  assert.ok(s.criterios.filter((x) => CRITERIA.find((c) => c.key === x.clave)!.block === "SANDLER").every((x) => x.nivel === null));
  const n = scoreOf(s);
  assert.equal(n.blocks.SANDLER, null);
  assert.equal(n.total, 40);
});

test("a level without its evidence is not counted, and with too few points there is no total", () => {
  const v = all("3");
  for (const x of v.criterios) x.evidencia = "";
  assert.equal(cleanScore(v), null); // nothing judged at all
  const few = all("NA");
  for (const x of few.criterios.slice(7, 7 + MIN_SCORED - 1)) x.nivel = "2";
  const n = scoreOf(cleanScore(few));
  assert.equal(n.judged, MIN_SCORED - 1);
  assert.equal(n.total, null);
});

test("unknown keys, repeated keys, odd levels and an odd kind are cleaned away", () => {
  const s = cleanScore({ tipo: "VENTA", criterios: [{ clave: "inventado", nivel: "3", evidencia: "x" }, { clave: "escuchar", nivel: "7", evidencia: "x" }, { clave: "nombre", nivel: "2", evidencia: "x" }, { clave: "nombre", nivel: "0", evidencia: "y" }, { clave: "<script>", nivel: "1", evidencia: "x" }], recomendaciones: [{ titulo: "", accion: "" }, { titulo: "A", accion: "b", frase: "c" }, 3] })!;
  assert.equal(s.tipo, "INTERNA");
  assert.deepEqual(s.criterios.map((x) => [x.clave, x.nivel]), [["escuchar", null], ["nombre", 2]]);
  assert.equal(s.recomendaciones.length, 1);
});

test("the bands: 85 excellent, 70 good, 50 partly, below that to improve", () => {
  assert.deepEqual([100, 85, 84, 70, 69, 50, 49, 0].map((n) => bandOf(n).es), ["Excelente", "Excelente", "Buena", "Buena", "A medias", "A medias", "Por mejorar", "Por mejorar"]);
});

test("the weakest points come lowest first, only levels 0 and 1", () => {
  const v = all("3");
  v.criterios.find((x) => x.clave === "cierre")!.nivel = "1";
  v.criterios.find((x) => x.clave === "dolor")!.nivel = "0";
  v.criterios.find((x) => x.clave === "tiempo")!.nivel = "2";
  assert.deepEqual(weakest(cleanScore(v)).map((x) => x.clave), ["dolor", "cierre"]);
});

test("the trend: average of the last meetings, the change of the last one, and the habits that keep coming out low", () => {
  const day = (n: number) => new Date(Date.UTC(2026, 11, n));
  const low = (keys: string[]) => { const v = all("3"); for (const x of v.criterios) if (keys.includes(x.clave)) x.nivel = "0"; return cleanScore(v); };
  const tr = scoreTrend([
    { at: day(1), score: low(["dolor", "presupuesto"]) },
    { at: day(5), score: low(["dolor"]) },
    { at: day(9), score: cleanScore(all("3")) },
    { at: day(10), score: null }, // no score: left out
  ]);
  assert.equal(tr.count, 3);
  assert.equal(tr.gaps[0].key, "dolor"); // low twice out of three: average 1.0
  assert.ok(!tr.gaps.some((g) => g.key === "presupuesto")); // low once: 0, 3, 3 = 2.0, not a habit
  assert.ok(tr.change! > 0); // the last one was the best
  assert.ok(tr.strengths.length > 0);
  assert.equal(scoreTrend([]).count, 0);
});

test("the result keeps the score, and cleans it", () => {
  const r = cleanResult({ calificacion: all("2") });
  assert.equal(scoreOf(r.calificacion).total, 67);
  assert.equal(cleanResult({}).calificacion, null);
});

test("the customer's history gets the summary, the pains and the commitments, never the score", () => {
  const r = cleanResult({ calificacion: all("1"), dolores: [{ nombre: "Paradas por repuestos", fuerza: "FUERTE", costo: "USD 4,000 por hora" }, { nombre: "Muchos proveedores", costo: "No se preguntó" }], compromisos: [{ accion: "Enviar la lista de repuestos", responsable: "Ana", lado: "USTEDES", fecha: "viernes 26" }] });
  const notes = activityNotes("<h2>Resumen</h2><p>Hablamos de la línea 2.</p><ul><li>Uno</li><li>Dos</li></ul>", r);
  assert.ok(notes.startsWith("Resumen\nHablamos de la línea 2.\nUno\nDos"));
  assert.ok(notes.includes("- Paradas por repuestos (USD 4,000 por hora)"));
  assert.ok(notes.includes("- Muchos proveedores\n")); // "not asked" is left out
  assert.ok(notes.includes("- Enviar la lista de repuestos · Ana · viernes 26"));
  assert.ok(!/calificaci|score|\/100/i.test(notes));
  assert.ok(activityNotes("<p>" + "x".repeat(5000) + "</p>", r).length <= 4000);
});

test("addresses: ours and free mailboxes never point to a company", () => {
  assert.deepEqual(outsideMails(["Ana@Planta.com", "ana@planta.com", "tomas.rodriguez@importsoluciones.com", "sales@indsolusa.com", "x@sub.industrysolutionsusa.com", "no-es-correo", "p@gmail.com"]), ["ana@planta.com", "p@gmail.com"]);
  assert.equal(companyDomain("ana@planta.com"), "planta.com");
  assert.equal(companyDomain("p@gmail.com"), "");
  assert.equal(companyDomain("x@hotmail.es"), "");
  assert.equal(companyDomain("t@importsoluciones.com"), "");
  assert.equal(siteDomain("https://www.Planta.com/es?x=1"), "planta.com");
  assert.equal(siteDomain("planta.com.co"), "planta.com.co");
  assert.equal(siteDomain(null), "");
});

if (!process.exitCode) console.log(`meetings: ${passed} tests passed`);
