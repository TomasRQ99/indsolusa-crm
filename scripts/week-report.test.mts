// Informe semanal de mi equipo: the rules without database (src/lib/week-report-rules.ts, week-report-mail.ts).
// Run: npm run test:weekreport
import assert from "node:assert/strict";
import type { Insight } from "../src/lib/close-rules";
import {
  PERSON_TAG, REPORT, aiContent, aiEligible, aiResult, aiSchema, bannedIn, checkAi, emptyAi, numbersIn, personReport, putName, readMeetingPoints, readPersonReport, reportFacts, reportPrepDue, ruleQuestions, ruleSuggestions,
  nextReportDay, prepAhead, reportDayOf, strayFigure, strengthOf, talkPoints, teamOpening, teamReportDue, teamReportEarly, teamReportLate, teamRoundDue,
  type PersonReport, type ReportAi, type ReportInput, type ReportRisk,
} from "../src/lib/week-report-rules";
import { followLines, freezeTeamMail, personView, readFrozenTeamMail, teamReportMail, type FollowUp, type TeamMailInput } from "../src/lib/week-report-mail";

let passed = 0;
const test = (name: string, f: () => void) => { try { f(); passed++; } catch (e) { console.error(`FAIL ${name}\n  ${(e as Error).message}`); process.exitCode = 1; } };
/** A moment given in Bogotá time (UTC-5). */
const bogota = (y: number, m: number, d: number, h: number, min = 0) => new Date(Date.UTC(y, m - 1, d, h + 5, min));
const on = (...days: string[]) => (d: Date) => days.includes(d.toISOString().slice(0, 10));
const order = (s: string, ...parts: string[]) => { let at = -1; for (const p of parts) { const k = s.indexOf(p, at + 1); assert.ok(k > at, `«${p}» is missing or out of order`); at = k; } };

const fam = (a: number, b: number, c: number, d: number, e: number) => ({ FUTURO: a, CONVERTIR: b, CUMPLIR: c, CAJA: d, RECURSOS: e });
const look: Insight = { key: "future-share", kind: "look", fact: { es: "Dedicaste 14 % de tu tiempo a construir futuro.", en: "You gave 14 % of your time to building the future." }, ask: { es: "¿Valdría la pena proteger dos bloques para construir futuro la próxima semana?", en: "Would it be worth protecting two blocks for building the future next week?" }, act: { kind: "protect", family: "FUTURO", activity: null } };
const good: Insight = { key: "above-won", kind: "good", fact: { es: "Negocios ganados: 2, por encima de tu promedio de 1,1.", en: "Deals won: 2, above your average of 1.1." }, ask: { es: "¿Qué hiciste distinto esta semana que valga la pena repetir?", en: "What did you do differently this week that is worth repeating?" } };
const risk = (key: string, tone: ReportRisk["tone"], area: string, lead: string, es: string, n: number | null = null): ReportRisk => ({ key, area, areaName: area === "cash" ? { es: "Cartera", en: "Receivables" } : { es: "Cotizaciones", en: "Quotes" }, tone, lead, text: { es, en: es }, href: `/x/${key}`, in: n });

/** Laura's week of 18–22 January 2027, with the figures taken on Monday 25 at 5:10. */
const input = (o: Partial<ReportInput> = {}): ReportInput => ({
  week: "2027-01-18", at: "2027-01-25T10:10:00.000Z", role: "NEGOCIADOR_COMERCIAL",
  workdays: 5, holidays: 0, awayDays: 0, closedAt: "2027-01-22T22:30:00.000Z",
  goals: [
    { kind: "NEEDS", text: "Crear 3 Necesidades nuevas ZZSECRETO-OBJ", target: 3, total: 4, counted: true, result: "MET", carried: false },
    { kind: "MAIL_REPLIES", text: "Responder 5 correos pendientes", target: 5, total: 5, counted: true, result: "MET", carried: false },
    { kind: "SUPPLIERS", text: "Retomar 2 proveedores", target: 2, total: 1, counted: true, result: null, carried: true },
  ],
  session: { committed: 60, real: 50, held: true, state: "done", paused: false },
  outcomes: { needs: 4, proposals: 3, presentations: 2, decisions: 2, won: 2, esagara: 3150, deliveries: 1, invoiced: 18400, collected: 7900 },
  avg: { needs: 3.1, proposals: 2.4, presentations: 1.8, decisions: 1.5, won: 1.1, esagara: 2200, deliveries: 1.3, invoiced: 12900, collected: 11200 }, weeksBack: 8,
  targets: { month: "2027-01", rows: { needs: { target: 12, actual: 9 }, esagara: { target: 9000, actual: 6900 } } },
  trend: { weeks: ["2026-12-28", "2027-01-04", "2027-01-11", "2027-01-18"], rows: { needs: [2, 3, 3, 4], proposals: [4, 3, 2, 3], presentations: [1, 2, 2, 2], decisions: [1, 1, 2, 2], won: [1, 0, 1, 2], esagara: [1800, 2400, 2100, 3150], deliveries: [1, 2, 1, 1], invoiced: [9000, 14000, 12000, 18400], collected: [12000, 10500, 9800, 7900] } },
  planned: { byFamily: fam(360, 600, 480, 180, 300), total: 1920 },
  risk: [risk("c1", "risk", "cash", "Plásticos del Litoral · J-2612-0044", "Factura vencida, con saldo de $4,300.", -12), risk("q1", "attn", "quotes", "Molinos Santa Clara · J-2701-0031", "La cotización vence y el cliente no ha decidido.", 4)],
  insights: [good, look],
  ...o,
});
const zero = { needs: 0, proposals: 0, presentations: 0, decisions: 0, won: 0, esagara: 0, deliveries: 0, invoiced: 0, collected: 0 };
const blank = (o: Partial<ReportInput> = {}): ReportInput => input({ closedAt: null, goals: [], session: { committed: null, real: 0, held: false, state: "none", paused: false }, outcomes: zero, avg: null, weeksBack: 0, targets: null, trend: { weeks: ["2027-01-18"], rows: Object.fromEntries(Object.keys(zero).map((k) => [k, [0]])) as ReportInput["trend"]["rows"] }, planned: { byFamily: fam(0, 0, 0, 0, 0), total: 0 }, risk: [], insights: [], ...o });

/** What a well-behaved AI answers about Laura. */
const goodAnswer = () => ({
  recommendations: [
    { facts: ["res-collected", "riesgo"], es: { shows: `Recaudo: $7,900 esta semana; su promedio es $11,200. Tiene 2 asuntos en riesgo o por atender.`, cause: `Puede que el seguimiento de cartera de ${PERSON_TAG} haya quedado después de otras tareas de la semana.`, action: `Revisar juntos las facturas por vencer y definir quién llama a cada cliente, en 2 bloques esta semana.`, check: `En 3 semanas el recaudo de ${PERSON_TAG} vuelve a $11,200 o más por semana.` } },
    { facts: ["tend-proposals", "res-proposals"], es: { shows: "Propuestas enviadas en las últimas 4 semanas: 4, 3, 2 y 3.", cause: "Podría estar dedicando el tiempo a negocios ya abiertos.", action: "Elegir juntos 2 Necesidades para cotizar esta semana.", check: "En 4 semanas vuelve a enviar 3 o más propuestas por semana." } },
  ],
  questions: [{ es: "¿Qué hiciste distinto en los negocios que ganaste esta semana?" }, { es: "¿Qué te ayudaría a proteger el tiempo de prospección?" }, { es: "Qué necesitas de mí para la factura vencida?" }],
});
const report = (i: ReportInput = input(), ai?: ReportAi, name = "Laura Gómez"): PersonReport => personReport(name, i, ai ?? aiResult(goodAnswer(), reportFacts(i), ["ES"]));

// ---------- When ----------

test("it is prepared from 5:00 on the company's first working day, about the week before", () => {
  assert.equal(reportPrepDue(bogota(2027, 1, 25, 4, 59)), null);
  assert.deepEqual(reportPrepDue(bogota(2027, 1, 25, 5, 0)), { week: "2027-01-18", day: "2027-01-25" });
  assert.equal(reportPrepDue(bogota(2027, 1, 26, 9, 0)), null, "Tuesday of a normal week");
  assert.equal(reportPrepDue(bogota(2027, 1, 23, 9, 0)), null, "Saturday");
});
test("a Monday holiday moves the preparation and the send to Tuesday", () => {
  assert.equal(reportPrepDue(bogota(2027, 1, 11, 9, 0)), null, "Monday 11 January 2027 is a holiday");
  assert.deepEqual(reportPrepDue(bogota(2027, 1, 12, 5, 0)), { week: "2027-01-04", day: "2027-01-12" });
  assert.equal(teamReportDue(bogota(2027, 1, 11, 9, 0)), null);
  assert.deepEqual(teamReportDue(bogota(2027, 1, 12, 7, 0)), { week: "2027-01-04", day: "2027-01-12" });
});
test("it is due from 7:00 on the recipient's first working day, and only that day", () => {
  assert.equal(teamReportDue(bogota(2027, 1, 25, 6, 59)), null);
  assert.deepEqual(teamReportDue(bogota(2027, 1, 25, 7, 0)), { week: "2027-01-18", day: "2027-01-25" });
  assert.deepEqual(teamReportDue(bogota(2027, 1, 25, 23, 50)), { week: "2027-01-18", day: "2027-01-25" });
  assert.equal(teamReportDue(bogota(2027, 1, 26, 7, 0)), null);
  assert.equal(teamReportDue(bogota(2027, 1, 24, 12, 0)), null, "Sunday");
});
test("a recipient away on Monday gets it on their first day back; away all week, none", () => {
  const away = on("2027-01-25", "2027-01-26");
  assert.equal(teamReportDue(bogota(2027, 1, 25, 8, 0), away), null);
  assert.deepEqual(teamReportDue(bogota(2027, 1, 27, 7, 30), away), { week: "2027-01-18", day: "2027-01-27" });
  assert.equal(teamReportDue(bogota(2027, 1, 27, 8, 0), () => true), null);
});
test("a week's report goes out only during the week after it", () => {
  assert.equal(teamReportEarly("2027-01-18", bogota(2027, 1, 22, 18, 0)), true);
  assert.equal(teamReportEarly("2027-01-18", bogota(2027, 1, 25, 0, 5)), false);
  assert.equal(teamReportLate("2027-01-18", bogota(2027, 1, 31, 23, 0)), false);
  assert.equal(teamReportLate("2027-01-18", bogota(2027, 2, 1, 7, 0)), true);
});

// ---------- The facts ----------

test("the facts carry identifiers and every figure their sentence holds", () => {
  const f = reportFacts(input()), by = new Map(f.map((x) => [x.id, x]));
  for (const id of ["cierre", "objetivos", "objetivo-1", "objetivo-3", "sesion", "res-needs", "res-esagara", "res-collected", "tend-needs", "riesgo", "plan", "regla-above-won", "regla-future-share"]) assert.ok(by.has(id), `fact ${id}`);
  assert.equal(new Set(f.map((x) => x.id)).size, f.length, "identifiers are unique");
  assert.deepEqual(by.get("objetivos")!.figures.sort(), [0, 1, 2, 3]);
  assert.ok(by.get("res-esagara")!.figures.includes(3150) && by.get("res-esagara")!.figures.includes(2200) && by.get("res-esagara")!.figures.includes(9000) && by.get("res-esagara")!.figures.includes(6900));
  assert.ok(by.get("res-needs")!.figures.includes(3.1) && by.get("res-needs")!.figures.includes(8));
  assert.deepEqual(by.get("tend-needs")!.figures.sort(), [2, 3, 4]);
  assert.ok(by.get("sesion")!.figures.includes(60) && by.get("sesion")!.figures.includes(50) && by.get("sesion")!.figures.includes(83));
  assert.ok(by.get("regla-future-share")!.figures.includes(14));
  assert.ok(by.get("regla-above-won")!.figures.includes(1.1) && !by.get("regla-above-won")!.figures.includes(11), "a decimal comma reads as a decimal");
  assert.match(by.get("res-collected")!.text.es, /claramente abajo de su promedio/);
  // every figure written in a fact's own sentence is one of its figures
  for (const x of f) { assert.equal(strayFigure(x.text.es, "ES", x.figures, false), null, `${x.id} ES`); assert.equal(strayFigure(x.text.en, "EN", x.figures, false), null, `${x.id} EN`); }
});
test("an objective goes to the facts by its kind and figures, never by the words the person wrote", () => {
  const all = JSON.stringify(reportFacts(input()));
  assert.ok(!all.includes("ZZSECRETO-OBJ") && !all.includes("Responder 5 correos"));
  assert.match(all, /Objetivo 3 \(tipo: [^)]+\): meta 2; avance 1; resultado: por confirmar\./);
});
test("a week with nothing on record still says so in facts", () => {
  const by = new Map(reportFacts(blank()).map((x) => [x.id, x.text.es]));
  assert.equal(by.get("cierre"), "No ha cerrado la semana.");
  assert.equal(by.get("objetivos"), "Sin objetivos definidos esta semana.");
  assert.equal(by.get("sesion"), "Sin compromiso definido para la sesión del lunes.");
  assert.equal(by.get("riesgo"), "Nada en riesgo registrado ahora.");
  assert.ok(![...by.keys()].some((k) => k.startsWith("res-") || k.startsWith("tend-")));
});
test("a holiday is told as working days; an absence is never a fact", () => {
  const f = reportFacts(input({ holidays: 1, workdays: 3, awayDays: 1 }));
  assert.match(f.find((x) => x.id === "festivos")!.text.es, /4 días hábiles por 1 festivo/);
  assert.ok(!/ausen|absen|away/i.test(JSON.stringify(f)));
});

// ---------- Figures and banned words ----------

test("figures are read in both ways of writing them", () => {
  assert.deepEqual(numbersIn("Recaudó $7,900 y 19 % de 3.1", "ES").map((x) => [x.a, x.money, x.percent]), [[7900, true, false], [19, false, true], [3.1, false, false]]);
  assert.equal(numbersIn("USD 3.150", "ES")[0].b, 3150);
  assert.deepEqual(numbersIn("dos bloques y tres semanas", "ES").map((x) => x.a), [2, 3]);
  assert.deepEqual(numbersIn("once a week, two blocks", "EN").map((x) => x.a), [2], "«once» is not eleven in English");
  assert.deepEqual(numbersIn("2, 3, 3 y 4.", "ES").map((x) => x.a), [2, 3, 3, 4]);
});
test("a figure that is not in the facts is found; a small quantity to plan with passes only where planning is allowed", () => {
  assert.equal(strayFigure("Recaudó $7,900; su promedio es $11,200.", "ES", [7900, 11200], false), null);
  assert.equal(strayFigure("Recaudó $7,950.", "ES", [7900, 11200], false), "$7,950");
  assert.equal(strayFigure("Acordar 2 bloques durante 4 semanas.", "ES", [], true), null);
  assert.equal(strayFigure("Acordar 2 bloques.", "ES", [], false), "2");
  assert.equal(strayFigure("Volver a 18 % o más.", "ES", [], true), "18 %");
  assert.equal(strayFigure("Recaudar $500 más.", "ES", [], true), "$500");
  assert.equal(strayFigure("Llamar a 25 clientes.", "ES", [], true), "25");
  assert.equal(strayFigure("Proteger dos bloques.", "ES", [], false), "dos");
});
test("scores, other people, personality, discipline, pay and private matters never get through", () => {
  for (const s of ["Su puntaje es bajo.", "Rinde menos que sus compañeros.", "Está por debajo del promedio del equipo.", "Es una persona desorganizada.", "Tiene mala actitud.", "Conviene un llamado de atención.", "Revisar su comisión.", "Evaluar su despido.", "Puede deberse a su salud.", "Tuvo ausencias.", "Ver https://x.co", "She is lazy.", "Compare with her teammates.", "Consider a written warning.", "Review her bonus.", "A 7/10 week.", "[OTRA] hizo algo."])
    assert.ok(bannedIn(s), s);
  for (const s of ["Recaudó $7,900; su promedio es $11,200.", `Puede que ${PERSON_TAG} haya priorizado las entregas.`, "Acordar dos bloques de prospección.", "Está claramente abajo de su promedio."]) assert.equal(bannedIn(s), null, s);
});

// ---------- The AI's answer ----------

test("a well-behaved answer is kept whole", () => {
  const c = checkAi(goodAnswer(), reportFacts(input()), ["ES"]);
  assert.equal(c.recs.length, 2);
  assert.deepEqual(c.recs[0].facts, ["res-collected", "riesgo"]);
  assert.equal(c.questions.ES!.length, 3);
  assert.equal(c.questions.ES![2], "¿Qué necesitas de mí para la factura vencida?", "the opening mark is added");
  assert.deepEqual(c.dropped, []);
});
test("the AI inventing a figure: that suggestion is discarded, the rest stays", () => {
  const a = goodAnswer();
  a.recommendations[0].es.shows = "Recaudo: $7,900 esta semana; su promedio es $12,500.";
  const c = checkAi(a, reportFacts(input()), ["ES"]);
  assert.equal(c.recs.length, 1);
  assert.deepEqual(c.recs[0].facts, ["tend-proposals", "res-proposals"]);
  assert.deepEqual(c.dropped.map((d) => [d.what, d.why]), [["rec", "figure"]]);
  assert.match(c.dropped[0].detail!, /12,500/);
});
test("a figure of a fact the suggestion does not cite does not count", () => {
  const a = goodAnswer();
  a.recommendations[0].facts = ["riesgo"];
  assert.equal(checkAi(a, reportFacts(input()), ["ES"]).recs.length, 1, "$7,900 belongs to res-collected, which is no longer cited");
});
test("a suggestion with no fact, with a fact that does not exist, or with a calculation of its own is discarded", () => {
  const facts = reportFacts(input());
  const one = (change: (r: ReturnType<typeof goodAnswer>["recommendations"][number]) => void) => { const a = goodAnswer(); change(a.recommendations[0]); return checkAi(a, facts, ["ES"]).dropped.map((d) => d.why); };
  assert.deepEqual(one((r) => { r.facts = []; }), ["no-facts"]);
  assert.deepEqual(one((r) => { r.facts = ["res-collected", "hecho-inventado"]; }), ["unknown-fact"]);
  assert.deepEqual(one((r) => { r.es.shows = "Recaudó la mitad de su promedio."; }), ["calc"]);
  assert.deepEqual(one((r) => { r.es.cause = ""; }), ["shape"]);
  assert.deepEqual(one((r) => { r.es.action = "x".repeat(REPORT.textMax + 1); }), ["length"]);
  assert.deepEqual(one((r) => { r.es.action = "Revisar su comisión de este mes."; }), ["banned"]);
  assert.deepEqual(one((r) => { r.es.check = "En 3 semanas recauda $15,000 por semana."; }), ["figure"]);
  assert.deepEqual(one((r) => { r.es.cause = "Puede que dedique 30 % del tiempo a otra cosa."; }), ["figure"]);
});
test("in two languages a suggestion must pass in both, and a question too", () => {
  const facts = reportFacts(input());
  const both = { recommendations: [{ facts: ["res-won"], es: { shows: "Negocios ganados: 2 esta semana.", cause: "Puede que haya cerrado decisiones pendientes.", action: "Repetir lo que funcionó.", check: "En 3 semanas mantiene 2 o más." }, en: { shows: "Deals won: 2 this week.", cause: "They may have closed pending decisions.", action: "Repeat what worked.", check: "In 3 weeks they keep 2 or more." } }], questions: [{ es: "¿Qué funcionó?", en: "What worked?" }, { es: "¿Qué sigue?", en: "What is next" }] };
  const c = checkAi(both, facts, ["ES", "EN"]);
  assert.equal(c.recs.length, 1);
  assert.equal(c.recs[0].text.EN!.shows, "Deals won: 2 this week.");
  assert.deepEqual(c.questions, { ES: ["¿Qué funcionó?"], EN: ["What worked?"] });
  both.recommendations[0].en.shows = "Deals won: 5 this week.";
  assert.equal(checkAi(both, facts, ["ES", "EN"]).recs.length, 0);
});
test("at most two suggestions and three questions are kept; nonsense is nothing", () => {
  const a = goodAnswer();
  a.recommendations.push({ ...a.recommendations[1] }, { ...a.recommendations[1] });
  a.questions.push({ es: "¿Otra?" }, { es: "¿Y otra?" });
  const c = checkAi(a, reportFacts(input()), ["ES"]);
  assert.equal(c.recs.length, 2);
  assert.equal(c.questions.ES!.length, 3);
  for (const junk of [null, "texto", 7, [], { recommendations: "x", questions: 3 }]) assert.deepEqual(checkAi(junk, reportFacts(input()), ["ES"]).recs, []);
  assert.equal(aiResult({ recommendations: [], questions: [] }, reportFacts(input()), ["ES"]).state, "RULES");
  assert.equal(aiResult(goodAnswer(), reportFacts(input()), ["ES"]).state, "AI");
});
test("the AI is asked only with four weeks of the person's own history, and never about a week mostly away", () => {
  assert.equal(aiEligible(input()), "ok");
  assert.equal(aiEligible(input({ weeksBack: 3 })), "FEW");
  assert.equal(aiEligible(input({ weeksBack: 4 })), "ok");
  assert.equal(aiEligible(input({ workdays: 0, awayDays: 5 })), "AWAY");
  assert.equal(aiEligible(input({ workdays: 2, awayDays: 3 })), "AWAY");
  assert.equal(aiEligible(input({ workdays: 4, awayDays: 1 })), "ok");
});
test("what goes to the AI: facts and identifiers, the person as a placeholder, nothing else", () => {
  const i = input({ awayDays: 1, workdays: 4 }), sent = JSON.stringify(aiContent(i, reportFacts(i), ["ES"]));
  assert.ok(sent.includes(PERSON_TAG) && sent.includes('"id":"res-needs"'));
  for (const no of ["Laura", "Gómez", "ZZSECRETO", "Plásticos del Litoral", "J-2612-0044", "NEGOCIADOR", "2027-01", "ausen", '"en"']) assert.ok(!sent.includes(no), `«${no}» must not be sent`);
  const two = aiContent(i, reportFacts(i), ["ES", "EN"]);
  assert.deepEqual(two.idiomas, ["es", "en"]);
  assert.ok("en" in two.hechos[0] && "es" in two.hechos[0]);
});
test("the answer format asks only for the languages needed", () => {
  const s = aiSchema(["ES"]) as { properties: { recommendations: { items: { required: string[]; properties: Record<string, unknown> } }; questions: { items: { required: string[] } } } };
  assert.deepEqual(s.properties.recommendations.items.required, ["facts", "es"]);
  assert.ok(!("en" in s.properties.recommendations.items.properties));
  const b = aiSchema(["ES", "EN"]) as typeof s;
  assert.deepEqual(b.properties.questions.items.required, ["es", "en"]);
  assert.ok(!JSON.stringify(b).includes("minItems") && !JSON.stringify(b).includes("maxLength"), "no constraint the API rejects");
});
test("the name goes back in only when a text is shown", () => {
  assert.equal(putName(`El recaudo de ${PERSON_TAG} bajó; [persona] lo sabe.`, "Laura"), "El recaudo de Laura bajó; Laura lo sabe.");
});

// ---------- Fixed rules ----------

test("the strength follows a fixed order and always has its evidence", () => {
  assert.deepEqual([strengthOf(input(), true)!.kind, strengthOf(input(), true)!.fact], ["above", "res-won"]);
  assert.match(strengthOf(input(), true)!.text, /Negocios ganados: 2 esta semana; su promedio es 1\.1 por semana\./);
  const noGood = { insights: [look] };
  assert.equal(strengthOf(input({ ...noGood, goals: input().goals.slice(0, 2) }), true)!.kind, "goals-all");
  assert.equal(strengthOf(input({ ...noGood, session: { committed: 60, real: 65, held: true, state: "done", paused: false } }), true)!.kind, "session");
  assert.equal(strengthOf(input(noGood), true)!.kind, "goals-some");
  assert.equal(strengthOf(input({ ...noGood, goals: [] }), true)!.kind, "closed");
  assert.equal(strengthOf(blank(), true), null);
  assert.equal(strengthOf(input({ workdays: 0, awayDays: 5 }), true), null);
});
test("the fixed-rule suggestions quote what SOLU told the person; the questions are always two or three", () => {
  assert.deepEqual(ruleSuggestions(input(), true).map((x) => x.key), ["future-share"]);
  assert.match(ruleSuggestions(input(), true)[0].said, /Dedicaste 14 %/);
  for (const i of [input(), blank(), input({ weeksBack: 1 }), input({ risk: [], insights: [], goals: [] })]) {
    const q = ruleQuestions(i, true);
    assert.ok(q.length >= REPORT.minQuestions && q.length <= REPORT.questions, String(q.length));
    assert.ok(q.every((x) => x.startsWith("¿") && x.endsWith("?")));
    assert.equal(new Set(q).size, q.length);
    assert.ok(ruleQuestions(i, false).every((x) => x.endsWith("?")));
  }
  assert.match(ruleQuestions(blank(), true).join(" "), /más fácil y más difícil de registrar/);
});

// ---------- One person, in words ----------

test("with the AI's verified suggestions the view labels them, cites their facts and puts the name back", () => {
  const v = personView(report(), "ES");
  assert.equal(v.suggestions.mode, "ai");
  assert.equal(v.suggestions.ai.length, 2);
  assert.equal(v.suggestions.ai[0].title, "Sugerencia de IA · 1 de 2");
  assert.match(v.suggestions.ai[0].cause, /seguimiento de cartera de Laura/);
  assert.equal(v.suggestions.ai[0].cites, "Recaudo · En riesgo ahora");
  assert.ok(!JSON.stringify(v).includes(PERSON_TAG));
  assert.deepEqual(v.questions.map((q) => q.ai), [true, true, true]);
  assert.equal(v.questionsNote, "Sugerencia de IA.");
  assert.equal(v.chips[0].text, "Cerró la semana el vie 22 ene");
  assert.equal(v.goalsLine, "3 objetivos: 2 cumplidos · 1 por confirmar");
  assert.equal(v.sessionLine, "1 h comprometidos · 50 min reales");
  assert.deepEqual(v.results!.rows.find((r) => r.key === "collected"), { key: "collected", name: "Recaudo", week: "$7,900", tone: "down", toneWord: "abajo", avg: "$11,200", target: null, soFar: null });
  assert.equal(v.trend.lines.find((l) => l.key === "needs")!.values, "2 · 3 · 3 · 4");
});
test("too little history says «Todavía no hay datos suficientes» and suggests nothing", () => {
  const i = input({ weeksBack: 2, insights: [look] }), v = personView(report(i, emptyAi("FEW")), "ES");
  assert.equal(v.suggestions.mode, "none");
  assert.match(v.suggestions.note, /^Todavía no hay datos suficientes\./);
  assert.equal(v.newcomer, "lleva 3 semanas en SOLU");
  assert.ok(v.questions.length >= 2 && v.questions.every((q) => !q.ai));
  assert.equal(v.questionsNote, "De reglas fijas de SOLU, sin IA.");
});
test("AI off, failing or leaving nothing: the fixed rules stand, and the view says which it was", () => {
  const note = (ai: ReportAi) => { const v = personView(report(input(), ai), "ES"); assert.equal(v.suggestions.mode, "rules"); assert.equal(v.suggestions.rules.length, 1); return v.suggestions.note; };
  assert.equal(note(emptyAi("OFF")), "La IA está apagada. Esto viene de las reglas fijas de SOLU, sin IA.");
  assert.equal(note(emptyAi("FAILED")), "La IA no respondió esta vez. Esto viene de las reglas fijas de SOLU, sin IA.");
  assert.match(note(emptyAi("PREVIEW")), /^Vista previa: la IA prepara sus sugerencias/);
  assert.match(note({ ...emptyAi("RULES"), dropped: 2 }), /^La IA propuso 2 textos que SOLU no pudo verificar contra los hechos, y se descartaron\./);
  assert.match(note(emptyAi("RULES")), /^La IA no encontró una sugerencia que los hechos sustenten\./);
  assert.match(personView(report(input({ insights: [] }), emptyAi("OFF")), "ES").suggestions.note, /tampoco encontraron algo que señalar/);
});
test("a person away all week is one plain fact, with no figures, strength, suggestion or question", () => {
  const v = personView(report(input({ workdays: 0, awayDays: 5 }), emptyAi("AWAY")), "ES");
  assert.match(v.away!, /^Estuvo fuera toda la semana, con ausencia aprobada\./);
  assert.deepEqual(v.chips.map((c) => c.text), ["Fuera toda la semana"]);
  assert.equal(v.suggestions.mode, "none");
  assert.deepEqual(v.questions, []);
  const some = personView(report(input({ workdays: 4, awayDays: 1 })), "ES");
  assert.equal(some.awayNote, "Tuvo 1 día de ausencia aprobada esta semana.");
  assert.match(some.suggestions.note, /La IA no recibe las ausencias/);
});
test("the view reads in English too", () => {
  const i = input(), en = { recommendations: [{ facts: ["res-won"], es: { shows: "Negocios ganados: 2 esta semana.", cause: "Puede que haya cerrado decisiones pendientes.", action: "Repetir lo que funcionó.", check: "En 3 semanas mantiene 2 o más." }, en: { shows: "Deals won: 2 this week.", cause: "They may have closed pending decisions.", action: "Repeat what worked.", check: "In 3 weeks they keep 2 or more." } }], questions: [{ es: "¿Qué funcionó?", en: "What worked?" }, { es: "¿Qué sigue ahora?", en: "What comes next?" }] };
  const v = personView(report(i, aiResult(en, reportFacts(i), ["ES", "EN"])), "EN");
  assert.equal(v.suggestions.ai[0].shows, "Deals won: 2 this week.");
  assert.equal(v.suggestions.ai[0].title, "AI suggestion");
  assert.equal(v.role, "Commercial Negotiator");
  assert.deepEqual(v.questions.map((q) => q.text), ["What worked?", "What comes next?"]);
  // a reader in English of a report prepared only in Spanish still reads the suggestion
  assert.equal(personView(report(), "EN").suggestions.ai.length, 2);
});

// ---------- The team ----------

const team = (): TeamMailInput["people"] => [
  { id: "u-sergio", name: "Sergio Luna", follow: null, report: report(blank({ risk: [risk("q9", "attn", "quotes", "Aceros del Sur · J-2701-0040", "2 cotizaciones vencen esta semana.", 2)], outcomes: { ...zero, needs: 2 }, avg: { ...zero, needs: 3.4 }, weeksBack: 8 }), emptyAi("OFF"), "Sergio Luna") },
  { id: "u-laura", name: "Laura Gómez", follow: null, report: report() },
  { id: "u-andres", name: "Andrés Pardo", follow: null, report: report(input({ weeksBack: 1, avg: null, risk: [], insights: [], goals: [], session: { committed: 45, real: 45, held: true, state: "done", paused: false }, outcomes: { ...zero, deliveries: 3, needs: 1 }, targets: null }), emptyAi("FEW"), "Andrés Pardo") },
  { id: "u-zoe", name: "Zoe Ruiz", follow: null, report: report(input({ workdays: 0, awayDays: 5 }), emptyAi("AWAY"), "Zoe Ruiz") },
];
test("the team in one minute: sums, up to three to recognise and to attend, states in neutral words", () => {
  const op = teamOpening(team(), true);
  assert.equal(op.people, 4);
  assert.equal(op.outcomes.needs, 4 + 2 + 1 + 4);
  assert.equal(op.withAvg, 3);
  assert.deepEqual(op.recognise.map((x) => x.name), ["Andrés Pardo", "Laura Gómez"], "alphabetical, and nobody away");
  assert.deepEqual(op.attention.map((x) => x.name), ["Laura Gómez", "Sergio Luna"]);
  assert.match(op.attention[0].text, /Factura vencida/, "what is marked as risk comes before what needs care");
  assert.deepEqual(op.notClosed, ["Sergio Luna"]);
  assert.deepEqual(op.noCommit, ["Sergio Luna"]);
  assert.deepEqual(op.away, ["Zoe Ruiz"]);
  assert.equal(op.targets!.rows.needs!.target, 12 + 12);
});
test("the email: the team first, then each person in alphabetical order, with its buttons", () => {
  const m = teamReportMail({ week: "2027-01-18", scope: "leader", people: team() }, { name: "Marcela Ortiz", lang: "ES" }, { url: "https://solu.test", from: "solu@empresa.test", today: "2027-01-25" });
  assert.equal(m.subject, "SOLU: informe semanal de tu equipo · semana del 18 al 22 de enero · 4 personas");
  order(m.text, "Marcela, este es el informe de las 4 personas que acompañas", "EL EQUIPO EN UN MINUTO", "Para reconocer:", "Necesita tu atención:", "Cierre y compromiso:", "No ha cerrado la semana: Sergio Luna.", "Sin compromiso definido para el lunes: Sergio Luna.", "Fuera toda la semana, con ausencia aprobada: Zoe Ruiz.", "Andrés Pardo · Negociador Comercial · lleva 2 semanas en SOLU", "Todavía no hay datos suficientes.", "Laura Gómez · Negociador Comercial", "[Sugerencia de IA · 1 de 2]", "Hechos que usa, verificados por SOLU: Recaudo · En riesgo ahora.", "Para conversar:", "Seguimiento:", "Preparar conversación: https://solu.test/mi-plan/informe-equipo/persona/u-laura?w=2027-01-18#conversacion", "Sergio Luna", "La IA está apagada.", "Zoe Ruiz", "Estuvo fuera toda la semana", "Sin puntajes, clasificaciones ni comparaciones entre personas");
  assert.match(m.text, /quedó guardado con las cifras que SOLU tenía el lunes, 25 de enero a las 05:10/);
  assert.ok(m.html.includes('href="https://solu.test/mi-plan/informe-equipo/persona/u-andres?w=2027-01-18"') && m.html.includes("/mi-dia/panorama?de=u-laura"));
  assert.ok(!m.html.includes(PERSON_TAG) && !m.text.includes(PERSON_TAG));
  assert.ok(!m.html.includes("<script") && !m.html.includes("<img") && !/<style/i.test(m.html), "no script, picture or style sheet");
  assert.ok(m.html.includes('width="640"') && m.html.includes("max-width:640px"));
});
test("without SOLU's address there is no button; a preview says it is one; Gerencia reads «todas las personas»", () => {
  const m = teamReportMail({ week: "2027-01-18", scope: "all", people: team(), preview: true }, { name: "Gloria", lang: "ES" }, { url: null, today: "2027-01-25" });
  assert.ok(!m.html.includes("<a ") && !m.text.includes("http"));
  assert.match(m.subject, /^\[Vista previa\] SOLU: informe semanal/);
  assert.match(m.text, /Vista previa: todavía no se ha enviado/);
  assert.match(m.text, /las 4 personas que trabajan en SOLU/);
  assert.match(m.text, /Como Gerencia recibes a todas las personas que trabajan en SOLU; nadie recibe su propio informe/);
  assert.ok(!m.text.includes("quedó guardado"));
});
test("the email in English, for one person", () => {
  const m = teamReportMail({ week: "2027-01-18", scope: "leader", people: team().slice(1, 2) }, { name: "Mark Lee", lang: "EN" }, { url: "https://solu.test", today: "2027-01-25" });
  assert.match(m.subject, /^SOLU: your team's weekly report · week of January 18–22 · 1 person$/);
  order(m.text, "Mark, this is the report on the person you accompany", "THE TEAM IN ONE MINUTE", "Laura Gómez · Commercial Negotiator", "Facts:", "Strength to recognise:", "Suggestions:", "To discuss:", "Follow-up:", "Prepare conversation:", "No scores, rankings or comparisons between people");
  assert.ok(!/Hechos|Sugerencias:|Para conversar/.test(m.text));
});
test("the follow-up tells what was agreed between the two and what happened since", () => {
  const f: FollowUp = { last: { kind: { es: "Uno a uno", en: "One-on-one" }, heldOn: "2027-01-12" }, next: { id: "m2", on: "2027-01-28" }, commitments: [
    { what: "Practicar la llamada de descubrimiento", owner: "Laura Gómez", due: "2027-01-29", status: "OPEN", closedOn: null },
    { what: "Enviar seguimiento a 3 cotizaciones", owner: "Laura Gómez", due: "2027-01-15", status: "OPEN", closedOn: null },
    { what: "Leer el caso", owner: "Marcela Ortiz", due: "2027-01-20", status: "DONE", closedOn: "2027-01-19" },
  ] };
  const l = followLines(f, "2027-01-25", true);
  assert.equal(l[0], "Última conversación: uno a uno, el martes, 12 de enero.");
  assert.match(l[1], /Se acordó: «Practicar la llamada de descubrimiento» \(Laura Gómez\)\. Vence el vie 29 ene; sigue abierto\./);
  assert.match(l[2], /Vencía el vie 15 ene; sigue abierto\./);
  assert.match(l[3], /Desde entonces: se cumplió el mar 19 ene\./);
  assert.equal(l[4], "Próxima conversación programada: jueves, 28 de enero.");
  assert.deepEqual(followLines(null, "2027-01-25", true), ["Sin conversaciones registradas entre ustedes todavía."]);
  assert.match(followLines({ last: f.last, commitments: [], next: null }, "2027-01-25", true)[1], /No quedó ningún compromiso registrado/);
});

// ---------- What is kept ----------

test("what is kept reads back whole, and anything else reads as nothing", () => {
  const r = report(), back = readPersonReport(JSON.parse(JSON.stringify(r)));
  assert.deepEqual(back, r);
  for (const bad of [null, [], "x", { v: 2 }, { ...r, v: 2 }, { ...r, input: { ...r.input, week: "25/01" } }, { ...r, ai: { ...r.ai, state: "OTRO" } }, { ...r, input: { ...r.input, goals: null } }]) assert.equal(readPersonReport(bad), null);
  const frozen = freezeTeamMail({ week: "2027-01-18", scope: "leader", people: team() }, "ES");
  assert.deepEqual(frozen.people.map((p) => p.id), ["u-sergio", "u-laura", "u-andres", "u-zoe"]);
  assert.ok(!JSON.stringify(frozen).includes("outcomes"), "the reports are kept once per person, not in every recipient's record");
  assert.deepEqual(readFrozenTeamMail(JSON.parse(JSON.stringify(frozen))), frozen);
  for (const bad of [null, { v: 1 }, { v: 1, week: "x", people: [] }]) assert.equal(readFrozenTeamMail(bad), null);
});
test("«Preparar conversación» offers the points of the report, and keeps only what was chosen", () => {
  const p = talkPoints(report(), "ES");
  assert.deepEqual(p.map((x) => x.kind), ["strength", "suggestion", "suggestion", "risk", "risk", "question", "question", "question"]);
  assert.match(p[1].text, /Acción propuesta: Revisar juntos las facturas/);
  assert.ok(!JSON.stringify(p).includes(PERSON_TAG));
  const rules = talkPoints(report(input({ goals: [{ kind: "NEEDS", text: "Crear 3 Necesidades", target: 3, total: 1, counted: true, result: "PARTIAL", carried: false }] }), emptyAi("OFF")), "ES");
  assert.deepEqual(rules.map((x) => x.kind), ["strength", "suggestion", "objective", "risk", "risk", "question", "question", "question"]);
  assert.match(rules[1].text, /Dedicaste 14 %/);
  assert.equal(talkPoints(report(input(), emptyAi("FEW")), "ES").filter((x) => x.kind === "suggestion").length, 0);
  assert.deepEqual(readMeetingPoints({ v: 1, week: "2027-01-18", points: [{ kind: "question", label: "Pregunta", text: "¿Qué sigue?" }, { nope: 1 }] })!.points.length, 1);
  assert.equal(readMeetingPoints({ v: 2 }), null);
});

test("the worker looks every working day from 7:00, and the screens tell the next day it goes out", () => {
  assert.equal(teamRoundDue(bogota(2027, 1, 26, 6, 59)), null);
  assert.equal(teamRoundDue(bogota(2027, 1, 26, 7, 0)), "2027-01-26");
  assert.equal(teamRoundDue(bogota(2027, 1, 11, 9, 0)), null, "a holiday");
  assert.equal(teamRoundDue(bogota(2027, 1, 23, 9, 0)), null, "a Saturday");
  assert.equal(nextReportDay(bogota(2027, 1, 22, 17, 0)), "2027-01-25");
  assert.equal(nextReportDay(bogota(2027, 1, 24, 12, 0)), "2027-01-25", "on Sunday the next one is tomorrow");
  assert.equal(nextReportDay(bogota(2027, 1, 25, 6, 30)), "2027-01-25");
  assert.equal(nextReportDay(bogota(2027, 1, 25, 7, 0)), "2027-02-01");
  assert.equal(nextReportDay(bogota(2027, 1, 8, 10, 0)), "2027-01-12", "a Monday holiday moves it to Tuesday");
  assert.equal(reportDayOf("2027-01-18"), "2027-01-25");
  assert.equal(reportDayOf("2027-01-04"), "2027-01-12");
});

test("the screen knows whether a week's report is still to be prepared or its hour already passed", () => {
  // the report about the week of 18 Jan is prepared on Monday 25 Jan from 5:00
  assert.equal(prepAhead("2027-01-18", bogota(2027, 1, 23, 12, 0)), true, "on Saturday it is still ahead");
  assert.equal(prepAhead("2027-01-18", bogota(2027, 1, 25, 4, 59)), true);
  assert.equal(prepAhead("2027-01-18", bogota(2027, 1, 25, 5, 0)), false);
  assert.equal(prepAhead("2027-01-18", bogota(2027, 1, 27, 10, 0)), false, "turned on mid-week: its hour passed");
  // a Monday holiday (11 Jan 2027) moves the preparation to Tuesday
  assert.equal(prepAhead("2027-01-04", bogota(2027, 1, 11, 9, 0)), true);
  assert.equal(prepAhead("2027-01-04", bogota(2027, 1, 12, 5, 0)), false);
});

test("someone whose report could not be built is named in the email, never left out in silence", () => {
  const i: TeamMailInput = { week: "2027-01-18", scope: "leader", people: [{ id: "u1", name: "Laura Gómez", report: report(), follow: null }], missing: ["Pedro Díaz"] };
  const m = teamReportMail(i, { name: "Carlos Ruiz", lang: "ES" }, { url: "https://solu.test", today: "2027-01-25" });
  assert.match(m.text, /SOLU no pudo preparar esta vez el informe de Pedro Díaz/);
  assert.ok(m.html.includes("Pedro Díaz"));
  assert.ok(!teamReportMail({ ...i, missing: [] }, { name: "Carlos Ruiz", lang: "ES" }, { url: null, today: "2027-01-25" }).text.includes("no pudo preparar"));
});

console.log(`${passed} passed${process.exitCode ? " (some failed)" : ""}`);
