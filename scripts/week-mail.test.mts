// Mi semana por correo: the rules without database (src/lib/week-mail-rules.ts). Run: npm run test:weekmail
import assert from "node:assert/strict";
import type { Insight } from "../src/lib/close-rules";
import type { Progress } from "../src/lib/monday-rules";
import {
  WEEK_MAIL, WEEK_MAIL_PATH, attentionOf, dayShort, didWell, freezeWeekMail, goalState, mayTrySend, nextDates, oneImprovement, outcomeCell, outcomeRows, readFrozenWeekMail, readWeekMailSettings, sendState, weekMail,
  weekMailDue, weekMailEmpty, weekMailLate, weekSentence, weekSpan,
  type MailGoal, type MailItem, type WeekMailInput,
} from "../src/lib/week-mail-rules";

let passed = 0;
const test = (name: string, f: () => void) => { try { f(); passed++; } catch (e) { console.error(`FAIL ${name}\n  ${(e as Error).message}`); process.exitCode = 1; } };
/** A moment given in Bogotá time (UTC-5). */
const bogota = (y: number, m: number, d: number, h: number, min = 0) => new Date(Date.UTC(y, m - 1, d, h + 5, min));
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const on = (...days: string[]) => (d: Date) => days.includes(d.toISOString().slice(0, 10));
const order = (s: string, ...parts: string[]) => { let at = -1; for (const p of parts) { const k = s.indexOf(p, at + 1); assert.ok(k > at, `«${p}» is missing or out of order`); at = k; } };

const prog = (total: number, target: number, o: Partial<Progress> = {}): Progress => ({ recorded: total, manual: 0, total, target, counted: true, ...o });
const goal = (text: string, total: number, target: number, o: Partial<MailGoal> = {}): MailGoal => ({ text, progress: prog(total, target), result: null, proposed: total >= target ? "MET" : total > 0 ? "PARTIAL" : "MISSED", canCarry: total < target, ...o });
const item = (key: string, tone: MailItem["tone"], lead: string, text: string, n: number | null = null): MailItem => ({ key, tone, lead, text, href: `/x/${key}`, in: n });
const zero = { needs: 0, proposals: 0, presentations: 0, decisions: 0, won: 0, esagara: 0, deliveries: 0, invoiced: 0, collected: 0 };
const fam = (a: number, b: number, c: number, d: number, e: number) => ({ FUTURO: a, CONVERTIR: b, CUMPLIR: c, CAJA: d, RECURSOS: e });
const look: Insight = { key: "future-share", kind: "look", fact: { es: "Dedicaste 14 % de tu tiempo a construir futuro.", en: "You gave 14 % of your time to building the future." }, ask: { es: "¿Valdría la pena proteger dos bloques para construir futuro la próxima semana?", en: "Would it be worth protecting two blocks for building the future next week?" }, act: { kind: "protect", family: "FUTURO", activity: null } };
const good: Insight = { key: "above-won", kind: "good", fact: { es: "Negocios ganados: 2, por encima de tu promedio de 1,1.", en: "Deals won: 2, above your average of 1.1." }, ask: { es: "¿Qué hiciste distinto esta semana que valga la pena repetir?", en: "What did you do differently this week that is worth repeating?" } };

/** Laura's week of 18–22 January 2027, told on Friday 22. */
const input = (o: Partial<WeekMailInput> = {}): WeekMailInput => ({
  week: "2027-01-18", day: "2027-01-22", closed: null,
  blocks: { planned: 14, executed: 11, moved: 2 },
  goals: [goal("Crear 3 Necesidades nuevas", 4, 3, { result: "MET" }), goal("Responder 5 correos pendientes", 5, 5, { result: "MET", progress: prog(5, 5, { recorded: 3, manual: 2 }) }), goal("Retomar 2 proveedores sin compras recientes", 1, 2)],
  session: { committed: 60, real: 50, held: true, state: "done", paused: false },
  outcomes: { needs: 4, proposals: 3, presentations: 2, decisions: 2, won: 2, esagara: 3150, deliveries: 1, invoiced: 18400, collected: 7900 },
  avg: { needs: 3.1, proposals: 2.4, presentations: 1.8, decisions: 1.5, won: 1.1, esagara: 2200, deliveries: 1.3, invoiced: 12900, collected: 11200 }, weeksBack: 8,
  targets: { month: "2027-01", rows: { needs: { target: 12, actual: 9 }, decisions: { target: 6, actual: 4 }, esagara: { target: 9000, actual: 6900 } } },
  time: { plannedBy: fam(360, 600, 480, 180, 300), realBy: fam(270, 660, 555, 120, 360), plannedTotal: 1920, realTotal: 1965, unplanned: 200 },
  attention: [
    item("q1", "attn", "Molinos Santa Clara · J-2701-0031", "La cotización por USD 7.800 vence y el cliente no ha decidido.", 4),
    item("d1", "risk", "Empaques Andinos · J-2701-0012", "La entrega prometida ya pasó y no hay entrega registrada.", -2),
    item("c1", "risk", "Plásticos del Litoral · J-2612-0044", "Factura vencida, con saldo de USD 4.300.", -12),
    item("q2", "attn", "Envases del Trópico · J-2701-0019", "Cotización presentada hace 9 días, sin respuesta del cliente.", null),
  ],
  commitments: [{ id: "k1", what: "Practicar la llamada de descubrimiento con dos clientes", due: "2027-01-29", href: "/equipo/desarrollo#compromisos" }],
  opportunities: {
    quiet: [{ lead: "Alimentos Río Claro", text: "Sin contacto registrado hace 62 días.", href: "/accounts/a1" }, { lead: "Cartones del Pacífico", text: "Sin contacto registrado hace 51 días.", href: "/accounts/a2" }],
    suppliers: [{ lead: "Rodamientos Técnicos", text: "Última compra hace 120 días. 2 órdenes en tus Necesidades.", href: "/suppliers/s1" }],
    prospects: [{ lead: "Ana Pérez (Ingenio San Marcos)", text: "Revelado hace 20 días, aún sin explorar.", href: "/mercado/prospectos#p-1" }],
    totals: { quiet: 7, suppliers: 1, prospects: 1 },
  },
  insights: [good, look],
  next: {
    week: "2027-01-25", holidays: [], away: [], session: { day: "2027-01-25", minutes: 60, startMin: 480 }, blocks: 6,
    visits: [{ day: "2027-01-27", who: "Textiles Montaña" }],
    dates: [{ key: "q1", day: "2027-01-26", lead: "Molinos Santa Clara · J-2701-0031", text: "Vence la cotización.", href: "/cotizaciones/q1" }, { key: "o9", day: "2027-01-28", lead: "Envases del Trópico · J-2701-0007", text: "Entrega prometida al cliente.", href: "/deals/d9" }],
  },
  ...o,
});
const laura = { name: "Laura Gómez", lang: "ES" };
const URL = "https://solu.example";
const quietWeek = (o: Partial<WeekMailInput> = {}) => input({
  blocks: { planned: 0, executed: 0, moved: 0 }, goals: [], session: { committed: null, real: 0, held: false, state: "none", paused: false }, outcomes: zero, avg: null, weeksBack: 0, targets: null,
  time: { plannedBy: fam(0, 0, 0, 0, 0), realBy: fam(0, 0, 0, 0, 0), plannedTotal: 0, realTotal: 0, unplanned: 0 }, attention: [], commitments: [],
  opportunities: { quiet: [], suppliers: [], prospects: [], totals: { quiet: 0, suppliers: 0, prospects: 0 } }, insights: [],
  next: { week: "2027-01-25", holidays: [], away: [], session: null, blocks: 0, visits: [], dates: [] }, ...o,
});

// ---------- When it is due ----------

test("due: the person's last working day of the week, from the company's closing hour, company time", () => {
  assert.equal(weekMailDue(bogota(2027, 1, 22, 16, 59), "17:00"), null);
  assert.deepEqual(weekMailDue(bogota(2027, 1, 22, 17, 0), "17:00"), { week: "2027-01-18", day: "2027-01-22" });
  assert.deepEqual(weekMailDue(bogota(2027, 1, 22, 23, 50), "17:00"), { week: "2027-01-18", day: "2027-01-22" });
  assert.equal(weekMailDue(bogota(2027, 1, 21, 18, 0), "17:00"), null); // Thursday
  assert.equal(weekMailDue(bogota(2027, 1, 23, 18, 0), "17:00"), null); // Saturday: it is not sent late
  assert.equal(weekMailDue(bogota(2027, 1, 25, 8, 0), "17:00"), null); // next Monday
});
test("due: the hour is the company's «Hora del cierre diario de gestión»; anything unreadable reads as 17:00", () => {
  assert.equal(weekMailDue(bogota(2027, 1, 22, 15, 30), "16:00"), null);
  assert.ok(weekMailDue(bogota(2027, 1, 22, 16, 0), "16:00"));
  assert.equal(weekMailDue(bogota(2027, 1, 22, 16, 30), "nonsense"), null);
  assert.ok(weekMailDue(bogota(2027, 1, 22, 17, 0), null));
});
test("due: a Friday holiday moves it to Thursday; a Monday holiday changes nothing that week", () => {
  // Friday 25 December 2026 is Christmas: the week's last working day is Thursday 24.
  assert.deepEqual(weekMailDue(bogota(2026, 12, 24, 17, 5), "17:00"), { week: "2026-12-21", day: "2026-12-24" });
  assert.equal(weekMailDue(bogota(2026, 12, 25, 17, 5), "17:00"), null);
  // Monday 11 January 2027 is a holiday (Reyes): the email still goes out on Friday 15.
  assert.equal(weekMailDue(bogota(2027, 1, 14, 17, 5), "17:00"), null);
  assert.deepEqual(weekMailDue(bogota(2027, 1, 15, 17, 5), "17:00"), { week: "2027-01-11", day: "2027-01-15" });
});
test("due: an approved absence on Friday moves it to the person's last day at work; away all week, none", () => {
  assert.deepEqual(weekMailDue(bogota(2027, 1, 21, 17, 5), "17:00", on("2027-01-22")), { week: "2027-01-18", day: "2027-01-21" });
  assert.equal(weekMailDue(bogota(2027, 1, 22, 17, 5), "17:00", on("2027-01-22")), null);
  const allWeek = on("2027-01-18", "2027-01-19", "2027-01-20", "2027-01-21", "2027-01-22");
  for (const d of [18, 19, 20, 21, 22]) assert.equal(weekMailDue(bogota(2027, 1, d, 18, 0), "17:00", allWeek), null);
});
test("late: a send asked for a week that is over is not sent", () => {
  assert.equal(weekMailLate("2027-01-18", bogota(2027, 1, 22, 17, 0)), false);
  assert.equal(weekMailLate("2027-01-18", bogota(2027, 1, 24, 23, 59)), false);
  assert.equal(weekMailLate("2027-01-18", bogota(2027, 1, 25, 0, 0)), true);
  // 20:00 in Bogotá on Sunday is already Monday in UTC: the company day rules.
  assert.equal(weekMailLate("2027-01-18", new Date(Date.UTC(2027, 0, 25, 1, 0))), false);
});

// ---------- The record of each send ----------

test("once per week: only a send that clearly failed is tried again, at most three times in all", () => {
  const row = (status: string, attempts = 1) => ({ status, attempts, updatedAt: new Date() });
  assert.equal(mayTrySend(null), true);
  assert.equal(mayTrySend(row("SENT")), false);
  assert.equal(mayTrySend(row("SENDING")), false); // another round is sending it right now
  assert.equal(mayTrySend(row("UNCERTAIN")), false); // may have gone out: never repeated by itself
  assert.equal(mayTrySend(row("FAILED", 1)), true);
  assert.equal(mayTrySend(row("FAILED", 2)), true);
  assert.equal(mayTrySend(row("FAILED", WEEK_MAIL.tries)), false);
  assert.equal(mayTrySend({ ...row("FAILED", 1), review: "LEFT" }), false); // Gerencia left it as it is: the worker does not try again
  assert.equal(mayTrySend({ ...row("FAILED", 1), review: "RESENT" }), true);
});
test("a send left «enviando» because the server stopped reads as uncertain, and stays closed to the worker", () => {
  const now = bogota(2027, 1, 22, 18, 0);
  const row = (min: number, status = "SENDING") => ({ status, attempts: 1, updatedAt: new Date(now.getTime() - min * 60e3) });
  assert.equal(sendState(row(2), now), "SENDING");
  assert.equal(sendState(row(WEEK_MAIL.stuckMinutes + 1), now), "UNCERTAIN");
  assert.equal(mayTrySend(row(WEEK_MAIL.stuckMinutes + 1)), false);
  assert.equal(sendState(row(500, "SENT"), now), "SENT");
  assert.equal(sendState(row(1, "FAILED"), now), "FAILED");
  assert.equal(sendState(row(1, "???"), now), "UNCERTAIN"); // an unknown state is never read as «it did not go out»
});
test("settings: it starts off, and a broken value reads as off with nobody stopped", () => {
  assert.deepEqual(readWeekMailSettings(null), { own: false, off: [], by: null, at: null, team: false, teamBy: null, teamAt: null });
  assert.deepEqual(readWeekMailSettings({ own: "yes", off: "u1", team: 1 }), { own: false, off: [], by: null, at: null, team: false, teamBy: null, teamAt: null });
  assert.deepEqual(readWeekMailSettings({ own: true, off: ["u1", "u1", "", 3], by: " Marcela ", at: "2027-01-20T10:00:00.000Z" }), { own: true, off: ["u1"], by: "Marcela", at: "2027-01-20T10:00:00.000Z", team: false, teamBy: null, teamAt: null });
  assert.deepEqual(readWeekMailSettings({ team: true, teamBy: " Gloria ", teamAt: "2027-01-22T15:00:00.000Z" }), { own: false, off: [], by: null, at: null, team: true, teamBy: "Gloria", teamAt: "2027-01-22T15:00:00.000Z" }, "the team's report has its own switch");
});
test("the email as it went out: what is kept reads back the same email; anything else reads as nothing", () => {
  const kept = JSON.parse(JSON.stringify(freezeWeekMail(input(), "ES", true)));   // as the database gives it back
  const back = readFrozenWeekMail(kept)!;
  assert.equal(back.lang, "ES"); assert.equal(back.insteadOfDay, true);
  const a = weekMail(input(), { name: "Marcela Torres", lang: "ES" }, { url: "https://solu.test", from: "ventas@solu.test", insteadOfDay: true });
  const b = weekMail(back.input, { name: "Marcela Torres", lang: back.lang }, { url: "https://solu.test", from: "ventas@solu.test", insteadOfDay: back.insteadOfDay });
  assert.equal(b.subject, a.subject); assert.equal(b.text, a.text); assert.equal(b.html, a.html);
  assert.equal(readFrozenWeekMail(JSON.parse(JSON.stringify(freezeWeekMail(input(), "EN", false))))!.lang, "EN");
  for (const bad of [null, undefined, "x", 3, [], {}, { v: 2, input: input() }, { v: 1 }, { v: 1, input: null }, { v: 1, input: { ...input(), week: "18/01/2027" } }, { v: 1, input: { ...input(), goals: null } }, { v: 1, input: { ...input(), next: [] } }])
    assert.equal(readFrozenWeekMail(bad), null);
});

// ---------- What goes first ----------

test("attention: risk first, then what needs care, the one that has waited longest first; up to five", () => {
  const a = attentionOf(input(), true);
  assert.deepEqual(a.items.map((x) => x.key), ["c1", "d1", "q1", "q2"]);
  assert.equal(a.more, 0);
  const many = attentionOf(input({ attention: [...input().attention, item("t1", "info", "Tarea", "Vence mañana.", 1), item("t2", "attn", "Otra", "Sin fecha.", null), item("t3", "attn", "Otra más", "Sin fecha.", null)] }), true);
  assert.equal(many.items.length, 5);
  assert.equal(many.more, 2);
  assert.ok(many.items.every((x) => x.tone !== "info"), "what only informs gives way to what needs care");
});
test("attention: with the same weight, what touches a customer, an order or money goes before the person's own to-dos", () => {
  const own = (x: MailItem): MailItem => ({ ...x, own: true });
  const a = attentionOf(input({ attention: [own(item("t1", "attn", "Llamar al banco", "Tenía fecha del lun 18 ene.", -3)), item("q9", "attn", "Cliente · COT-9", "Sin respuesta.", -1), own(item("t2", "risk", "Enviar el documento", "Vencido.", -1)), item("q8", "attn", "Cliente · COT-8", "Vence mañana.", 1)] }), true);
  assert.deepEqual(a.items.map((x) => x.key), ["t2", "q9", "q8", "t1"], "a risk is first whoever it belongs to; then the customer's, then the own to-do that has waited longest");
});
test("attention: a development commitment past its date or due this week takes its place; one due next week does not", () => {
  const due = (d: string) => attentionOf(input({ attention: [], commitments: [{ id: "k1", what: "Practicar la llamada", due: d, href: "/equipo/desarrollo#compromisos" }] }), true).items;
  assert.equal(due("2027-01-29").length, 0);
  const past = due("2027-01-20");
  assert.equal(past[0].lead, "Compromiso de desarrollo");
  assert.match(past[0].text, /su fecha era el mié 20 ene\. Ciérralo con lo que pasó o acuerda una nueva fecha\./);
  assert.match(due("2027-01-22")[0].text, /vence el vie 22 ene\./);
  assert.match(due("2027-01-24")[0].text, /vence el dom 24 ene\./);
});
test("next week's dates: holidays and days off always, then the nearest; nothing «Necesita tu atención» already named", () => {
  const d = nextDates(input(), true);
  // q1 is already under «Necesita tu atención»: it is not told twice.
  assert.deepEqual(d.map((x) => x.day), ["2027-01-27", "2027-01-28", "2027-01-29"]);
  assert.equal(d[0].lead, "Textiles Montaña");
  assert.match(d[2].text, /Vence «Practicar la llamada de descubrimiento con dos clientes»\./);
  const hol = nextDates(input({ next: { ...input().next, holidays: ["2027-01-25"], away: ["2027-01-29"], session: { day: "2027-01-26", minutes: 45, startMin: 480 } } }), true);
  order(hol.map((x) => `${x.day} ${x.text}`).join("\n"), "2027-01-25 Festivo en Colombia.", "2027-01-26 Tu Lunes de prospección pasa a este día", "2027-01-29 Tienes una ausencia aprobada.");
  assert.ok(hol.length <= WEEK_MAIL.dates);
});
test("results: a row with nothing this week, nothing on average and no goal is left out", () => {
  assert.equal(outcomeRows(input()).length, 9);
  assert.deepEqual(outcomeRows(quietWeek({ outcomes: { ...zero, needs: 1 } })), ["needs"]);
  assert.deepEqual(outcomeRows(quietWeek({ targets: { month: "2027-01", rows: { esagara: { target: 5000, actual: 0 } } } })), ["esagara"]);
  assert.deepEqual(outcomeRows(quietWeek({ avg: { ...zero, collected: 900 }, weeksBack: 3 })), ["collected"]);
  assert.deepEqual(outcomeRows(quietWeek()), []);
});
test("figures: money as «$3,150», counts whole, averages with one decimal", () => {
  assert.equal(outcomeCell("esagara", 3150), "$3,150");
  assert.equal(outcomeCell("esagara", 2200.4, true), "$2,200");
  assert.equal(outcomeCell("needs", 4), "4");
  assert.equal(outcomeCell("needs", 3.125, true), "3.1");
  assert.equal(outcomeCell("won", 1, true), "1");
});
test("empty: nothing on record means no email; any one thing on record means there is one", () => {
  assert.equal(weekMailEmpty(quietWeek()), true);
  assert.equal(weekMailEmpty(input()), false);
  assert.equal(weekMailEmpty(quietWeek({ attention: [item("x", "info", "Tarea", "Vence hoy.", 0)] })), false);
  assert.equal(weekMailEmpty(quietWeek({ goals: [goal("Crear 1 Necesidad", 0, 1)] })), false);
  assert.equal(weekMailEmpty(quietWeek({ session: { committed: 60, real: 0, held: false, state: "late", paused: false } })), false);
  assert.equal(weekMailEmpty(quietWeek({ next: { ...quietWeek().next, blocks: 2 } })), false);
  assert.equal(weekMailEmpty(quietWeek({ opportunities: { quiet: [{ lead: "X", text: "y", href: null }], suppliers: [], prospects: [], totals: { quiet: 1, suppliers: 0, prospects: 0 } } })), false);
  // a holiday next week alone is not a reason to write
  assert.equal(weekMailEmpty(quietWeek({ next: { ...quietWeek().next, holidays: ["2027-01-25"] } })), true);
});

// ---------- The week in words ----------

test("the week in one sentence: results first, then objectives met, all from the record", () => {
  assert.equal(weekSentence(input(), "Laura", true), "Laura, esta semana ganaste 2 negocios con $3,150 de Eságara, creaste 4 Necesidades y cumpliste 2 de tus 3 objetivos.");
  assert.equal(weekSentence(input(), "Laura", false), "Laura, this week you won 2 deals with $3,150 of Eságara, you created 4 Needs, and you met 2 of your 3 objectives.");
  assert.equal(weekSentence(input({ outcomes: { ...zero, proposals: 1, collected: 900 }, goals: [] }), "Laura", true), "Laura, esta semana enviaste 1 propuesta y recaudaste $900.");
  assert.equal(weekSentence(input({ outcomes: zero, goals: [goal("Crear 1 Necesidad", 1, 1)] }), "Laura", true), "Laura, esta semana cumpliste tu objetivo de la semana.");
});
test("the sentence never says «0 de N»: with no result and no objective met it tells blocks and time, or what the email is", () => {
  const none = input({ outcomes: zero, goals: [goal("Crear 3 Necesidades", 0, 3)] });
  assert.equal(weekSentence(none, "Laura", true), "Laura, esta semana cerraste 11 de los 14 bloques que planeaste y registraste 32 h 45 de trabajo.");
  assert.equal(weekSentence(quietWeek(), "Laura", true), "Laura, esto es lo que SOLU tiene registrado de tu semana y lo que viene.");
  assert.equal(weekSentence(quietWeek({ blocks: { planned: 1, executed: 1, moved: 0 } }), "Laura", true), "Laura, esta semana cerraste el bloque que planeaste.");
});
test("an objective counts as met when the person confirmed it, or when it is reached and not yet confirmed", () => {
  assert.equal(goalState({ result: "MET", proposed: "PARTIAL" }), "MET");
  assert.equal(goalState({ result: "PARTIAL", proposed: "MET" }), "PARTIAL"); // the person's word wins
  assert.equal(goalState({ result: null, proposed: "MET" }), "MET");
  assert.equal(goalState({ result: null, proposed: null }), null);
});
test("did well: a result above the person's own average, told with this email's figures and the closing's question", () => {
  const w = didWell(input(), true)!;
  assert.equal(w.fact, "Negocios ganados: 2 esta semana; tu promedio es 1.1 por semana.");
  assert.equal(w.ask, "¿Qué hiciste distinto esta semana que valga la pena repetir?");
  const money = didWell(input({ insights: [{ ...good, key: "above-esagara" }] }), true)!;
  assert.equal(money.fact, "Eságara ganada: $3,150 esta semana; tu promedio es $2,200 por semana.");
});
test("did well: without that, the objectives met, the session held for the time committed, or every block closed; else nothing", () => {
  const allMet = input({ insights: [], goals: [goal("A", 1, 1), goal("B", 2, 2)] });
  assert.equal(didWell(allMet, true)!.fact, "Cumpliste los 2 objetivos que te pusiste para la semana.");
  const session = input({ insights: [], goals: [], session: { committed: 60, real: 70, held: true, state: "done", paused: false } });
  assert.equal(didWell(session, true)!.fact, "Tu sesión del lunes tuvo 1 h 10 de tiempo real; te habías comprometido a 1 h.");
  const blocks = input({ insights: [], goals: [], session: { committed: null, real: 0, held: false, state: "none", paused: false }, blocks: { planned: 5, executed: 5, moved: 0 } });
  assert.equal(didWell(blocks, true)!.fact, "Cerraste los 5 bloques que planeaste para la semana.");
  assert.equal(didWell(input({ insights: [] }), true)!.fact, "Cumpliste 2 de los 3 objetivos que te pusiste para la semana.");
  assert.equal(didWell(quietWeek(), true), null);
});
test("one improvement: the first thing worth a look, with ONE concrete step and where to do it", () => {
  const s = oneImprovement(input(), true)!;
  assert.equal(s.fact, "Dedicaste 14 % de tu tiempo a construir futuro.");
  assert.equal(s.step, "protege dos bloques para construir futuro en tu próxima semana.");
  assert.deepEqual(s.link, { label: "Proteger 2 bloques", path: "/mi-plan/cierre?w=2027-01-18#h-mejora" });
  const reserve = oneImprovement(input({ insights: [{ key: "unplanned", kind: "look", fact: { es: "El trabajo no planeado ocupó 30 % de tu tiempo; tu reserva para urgencias es 20 %.", en: "x" }, ask: { es: "?", en: "?" }, act: { kind: "reserve" } }] }), true)!;
  assert.equal(reserve.link!.path, "/profile#jornada");
  const over = oneImprovement(input({ insights: [{ key: "over-CUMPLIR", kind: "look", fact: { es: "Cumplir tomó 2 h más de lo que planeaste.", en: "x" }, ask: { es: "?", en: "?" }, act: { kind: "plan" } }] }), true)!;
  assert.equal(over.link!.path, "/mi-plan?w=2027-01-25");
  assert.match(over.step, /dale a esa familia el tiempo que realmente tomó/);
});
test("one improvement: with nothing from the closing's rules, the session with no real time, no time told, or no objectives", () => {
  const noSession = oneImprovement(input({ insights: [], session: { committed: 60, real: 0, held: false, state: "late", paused: false } }), true)!;
  assert.match(noSession.fact, /Te comprometiste a 1 h para tu Lunes de prospección y la sesión no tiene tiempo real anotado\./);
  assert.equal(noSession.link!.path, "/mi-plan/prospeccion");
  // a week with no working day for the session is nobody's improvement
  const off = oneImprovement(input({ insights: [], session: { committed: 60, real: 0, held: false, state: "off", paused: false } }), true);
  assert.equal(off, null);
  const noTime = oneImprovement(input({ insights: [], time: { ...input().time, realTotal: 0 } }), true)!;
  assert.match(noTime.fact, /Planeaste 14 bloques y no hay tiempo real anotado esta semana\./);
  const noGoals = oneImprovement(input({ insights: [], goals: [] }), true)!;
  assert.equal(noGoals.fact, "Esta semana no tuviste objetivos de la semana.");
  assert.match(noGoals.step, /tú decides cuáles y cuántos/);
});
test("one improvement: a session clearly shorter than committed, or less than half of the planned blocks closed", () => {
  const held = (real: number) => oneImprovement(input({ insights: [], session: { committed: 60, real, held: true, state: "done", paused: false } }), true)!;
  assert.equal(held(30).fact, "Te comprometiste a 1 h para tu Lunes de prospección y la sesión tuvo 30 min de tiempo real.");
  assert.match(held(30).step, /deja ese bloque sin otra cita encima; si ese tiempo no cabe en tu lunes, cambia el compromiso por uno que sí puedas cumplir\./);
  assert.equal(held(30).link!.path, "/mi-plan/prospeccion");
  assert.equal(held(44).link!.path, "/mi-plan/prospeccion");
  // three quarters of the time committed is not «clearly less»: nothing is said about the session
  assert.notEqual(oneImprovement(input({ insights: [], session: { committed: 60, real: 45, held: true, state: "done", paused: false } }), true)?.link?.path, "/mi-plan/prospeccion");
  const few = oneImprovement(input({ insights: [], blocks: { planned: 6, executed: 2, moved: 0 } }), true)!;
  assert.equal(few.fact, "Cerraste 2 de los 6 bloques que planeaste para la semana.");
  assert.match(few.step, /ciérralo en Hoy con lo que pasó; al que no alcances, ponle una fecha nueva ese mismo día\./);
  assert.equal(few.link!.path, "/mi-dia");
  // half of them closed, or a single block planned, is no improvement to propose
  assert.equal(oneImprovement(input({ insights: [], blocks: { planned: 6, executed: 3, moved: 0 } }), true), null);
  assert.equal(oneImprovement(input({ insights: [], blocks: { planned: 1, executed: 0, moved: 0 } }), true), null);
  assert.match(oneImprovement(input({ insights: [], blocks: { planned: 6, executed: 2, moved: 0 } }), false)!.fact, /You closed 2 of the 6 blocks you planned for the week\./);
});

// ---------- Dates in words ----------

test("the week in words: one month, two months, and in English", () => {
  assert.deepEqual(weekSpan("2027-01-18", true), { short: "del 18 al 22 de enero", long: "Lunes 18 a viernes 22 de enero de 2027" });
  assert.deepEqual(weekSpan("2026-12-28", true), { short: "del 28 de diciembre al 1 de enero", long: "Lunes 28 de diciembre a viernes 1 de enero de 2027" });
  assert.deepEqual(weekSpan("2027-01-18", false), { short: "January 18–22", long: "Monday, January 18 to Friday, January 22, 2027" });
  assert.equal(dayShort("2027-01-26", true), "mar 26 ene");
  assert.equal(dayShort("2027-01-26", false), "Tue, Jan 26");
});

// ---------- The email ----------

test("the email: the owner's nine sections, in her order", () => {
  const m = weekMail(input(), laura, { url: URL, from: "sales@indsolusa.com" });
  order(m.text, "Laura, esta semana ganaste 2 negocios", "Cerrar mi semana", "TUS OBJETIVOS", "TU SESIÓN DEL LUNES", "LO QUE PRODUJO TU SEMANA", "TU TIEMPO POR FAMILIA", "NECESITA TU ATENCIÓN", "OPORTUNIDADES", "LO QUE HICISTE BIEN, Y UNA MEJORA", "LA PRÓXIMA SEMANA", "Todo sale de lo registrado en SOLU");
  order(m.html, "Tus objetivos", "Tu sesión del lunes", "Lo que produjo tu semana", "Tu tiempo por familia", "Necesita tu atención", "Oportunidades", "Lo que hiciste bien, y una mejora", "La próxima semana");
  assert.equal(m.subject, "SOLU: tu semana del 18 al 22 de enero · 2 de 3 objetivos cumplidos · 2 negocios ganados");
  assert.equal(m.preheader, "Laura, esta semana ganaste 2 negocios con $3,150 de Eságara, creaste 4 Necesidades y cumpliste 2 de tus 3 objetivos.");
});
test("the email: a week not closed has «Cerrar mi semana» as its main button; a closed one opens the closing", () => {
  const open = weekMail(input(), laura, { url: URL });
  assert.match(open.html, /background:#0f4c75;border-radius:4px"><a href="https:\/\/solu\.example\/mi-plan\/cierre\?w=2027-01-18#h-cerrar"[^>]*>Cerrar mi semana<\/a>/);
  assert.match(open.text, /Tu semana todavía no está cerrada\./);
  const closed = weekMail(input({ closed: { at: "2027-01-22T21:40:00.000Z" } }), laura, { url: URL });
  assert.ok(!closed.text.includes("Cerrar mi semana"));
  assert.match(closed.text, /Abrir el cierre de mi semana: https:\/\/solu\.example\/mi-plan\/cierre\?w=2027-01-18/);
  assert.match(closed.text, /Cerraste tu semana el viernes, 16:40\./);
});
test("the email: each objective with its target, progress, result, and which are not confirmed", () => {
  const m = weekMail(input(), laura, { url: URL });
  assert.match(m.text, /3 objetivos: 2 cumplidos · 1 por confirmar/);
  assert.match(m.text, /- \[Cumplido\] Crear 3 Necesidades nuevas\n {4}Avance: 4 de 3/);
  assert.match(m.text, /- \[Cumplido\] Responder 5 correos pendientes\n {4}Avance: 5 de 5 · 3 registrados en SOLU · 2 marcados a mano/);
  assert.match(m.text, /- \[Por confirmar\] Retomar 2 proveedores sin compras recientes\n {4}Avance: 1 de 2 · SOLU propone «Parcial»: confírmalo al cerrar la semana\./);
  // an objective SOLU has no fact for and nothing marked: only the person knows
  const hand = weekMail(input({ goals: [goal("Ordenar mi base de contactos", 0, 1, { proposed: null, progress: prog(0, 1, { counted: false }) })] }), laura, { url: URL });
  assert.match(hand.text, /Confírmalo al cerrar la semana: solo tú sabes cómo quedó\./);
  // seen before the last working day (the screen, «Enviármelo ahora»): SOLU proposes nothing yet for an objective it
  // does count, and says the week is still going — never «solo tú sabes», which is for what SOLU cannot count
  const going = weekMail(input({ goals: [goal("Generar 1 Necesidad", 0, 1, { proposed: null }), goal("Enviar 3 propuestas", 1, 3, { proposed: null })] }), laura, { url: URL });
  assert.match(going.text, /- \[Por confirmar\] Generar 1 Necesidad\n {4}Avance: 0 de 1 · La semana sigue: lo confirmas al cerrarla\./);
  assert.match(going.text, /Avance: 1 de 3 · La semana sigue: lo confirmas al cerrarla\./);
  assert.doesNotMatch(going.text, /solo tú sabes/);
});
test("the email: the Monday session, committed and real", () => {
  const m = weekMail(input(), laura, { url: URL });
  assert.match(m.text, /Tiempo real: 50 min · Comprometido: 1 h/);
  assert.match(m.text, /Te comprometiste a 1 h y tu sesión tuvo 50 min de tiempo real\./);
  const none = weekMail(input({ session: { committed: null, real: 0, held: false, state: "none", paused: false } }), laura, { url: URL });
  assert.ok(!none.text.includes("TU SESIÓN DEL LUNES"), "with no commitment the section is left out");
});
test("the email: results against the person's own average and the month's goal, with a word and not only a colour", () => {
  const m = weekMail(input(), laura, { url: URL });
  assert.match(m.text, /Cada resultado frente a tu propio promedio de las últimas 8 semanas y a tu meta de enero\./);
  assert.match(m.text, /- Necesidades generadas: 4 · tu promedio 3\.1 · meta de enero 12, llevas 9/);
  assert.match(m.text, /- Negocios ganados: 2 \(arriba\) · tu promedio 1\.1\n/);
  assert.match(m.text, /- Eságara ganada: \$3,150 \(arriba\) · tu promedio \$2,200 · meta de enero \$9,000, llevas \$6,900/);
  assert.match(m.text, /- Recaudo: \$7,900 \(abajo\) · tu promedio \$11,200/);
  assert.match(m.html, />arriba<\/span>/);
  assert.match(m.html, />abajo<\/span>/);
  assert.match(m.html, /Meta de enero/);
  assert.match(m.text, /Las metas son del mes, las de «Mis metas»: SOLU no tiene metas por semana\./);
});
test("the email: a new person with no history has no average column and is told why; nothing is compared", () => {
  const m = weekMail(input({ avg: null, weeksBack: 0, targets: null, insights: [] }), laura, { url: URL });
  assert.match(m.text, /Todavía no hay semanas anteriores para comparar: tu promedio aparece desde tu segunda semana en SOLU\./);
  assert.ok(!m.html.includes("Tu promedio"));
  assert.ok(!m.text.includes("(arriba)") && !m.text.includes("(abajo)"));
  assert.ok(!m.html.includes("Meta de"));
});
test("the email: time by family, planned and real, with the total and the work that was not planned", () => {
  const m = weekMail(input(), laura, { url: URL });
  assert.match(m.text, /- Construir futuro: planeado 6 h · real 4 h 30/);
  assert.match(m.text, /- Total: planeado 32 h · real 32 h 45/);
  assert.match(m.text, /Trabajo no planeado: 3 h 20, el 10 % de tu tiempo real\./);
});
test("the email: attention with the word of each mark, and opportunities up to three per list with the rest one click away", () => {
  const m = weekMail(input(), laura, { url: URL });
  order(m.text, "[Riesgo] Plásticos del Litoral · J-2612-0044.", "[Riesgo] Empaques Andinos · J-2701-0012.", "[Atención] Molinos Santa Clara · J-2701-0031.", "[Atención] Envases del Trópico · J-2701-0019.");
  assert.match(m.text, /\(hace 12 días\)/);
  order(m.text, "Clientes sin contactar:", "- Alimentos Río Claro: Sin contacto registrado hace 62 días.", "y 5 más: https://solu.example/mi-plan/prospeccion", "Proveedores sin compras recientes:", "Prospectos por explorar:", "Abrir las listas en Lunes de prospección");
});
test("the email: next week with its dates and the objectives that can move to Monday", () => {
  const m = weekMail(input(), laura, { url: URL });
  order(m.text, "LA PRÓXIMA SEMANA", "Lunes 25 a viernes 29 de enero de 2027.", "Ya tienes 6 bloques planeados para esa semana.", "Tu Lunes de prospección: lun 25 ene, 1 h.", "Fechas importantes:", "- mié 27 ene · Textiles Montaña. Visita planeada.", "- jue 28 ene · Envases del Trópico · J-2701-0007. Entrega prometida al cliente.", "Objetivos sin terminar que pueden pasar al lunes:", "- «Retomar 2 proveedores sin compras recientes»: falta 1.", "Pasar al lunes siguiente: https://solu.example/mi-plan/cierre?w=2027-01-18#lunes");
  const monday = weekMail(input({ next: { ...input().next, holidays: ["2027-01-25"], session: { day: "2027-01-26", minutes: 60, startMin: 480 } } }), laura, { url: URL });
  order(monday.text, "- lun 25 ene · Festivo en Colombia.", "- mar 26 ene · Tu Lunes de prospección pasa a este día");
  assert.ok(!monday.text.includes("Tu Lunes de prospección: lun 25 ene"));
});
test("the email: sections with nothing on record are left out", () => {
  const m = weekMail(quietWeek({ attention: [item("x", "attn", "Alpina · J-1", "Sin respuesta hace 9 días.", null)] }), laura, { url: URL });
  for (const gone of ["TUS OBJETIVOS", "TU SESIÓN DEL LUNES", "LO QUE PRODUJO TU SEMANA", "TU TIEMPO POR FAMILIA", "OPORTUNIDADES", "LO QUE HICISTE BIEN"]) assert.ok(!m.text.includes(gone), `${gone} should be left out`);
  order(m.text, "Laura, esto es lo que SOLU tiene registrado de tu semana y lo que viene.", "NECESITA TU ATENCIÓN", "UNA MEJORA PARA LA PRÓXIMA SEMANA", "LA PRÓXIMA SEMANA", "Todavía no tienes bloques planeados para esa semana.");
  assert.equal(m.subject, "SOLU: tu semana del 18 al 22 de enero");
});
test("the email: no AI, said so; internal, only the person; and how to stop it", () => {
  const m = weekMail(input(), laura, { url: URL, from: "sales@indsolusa.com" });
  assert.match(m.text, /Sale de reglas fijas de SOLU sobre tu propio registro, sin IA\. Tú decides\./);
  assert.match(m.text, /Este correo es interno y solo lo recibes tú; sale desde sales@indsolusa\.com\./);
  assert.match(m.text, /Para verlo en pantalla o dejar de recibirlo, escribe «Mi semana por correo» en la barra de búsqueda de SOLU; tu semana sigue disponible allí\./);
  assert.ok(m.text.includes(`${URL}${WEEK_MAIL_PATH}`));
  assert.ok(!/IA sugiere|Sugerencia de IA/.test(m.text));
});
test("the email: on the day it replaces the evening email it says so, and only then", () => {
  assert.ok(!weekMail(input(), laura, { url: URL }).text.includes("reemplaza al correo de la tarde"));
  const m = weekMail(input(), laura, { url: URL, insteadOfDay: true });
  assert.match(m.text, /Hoy este correo reemplaza al correo de la tarde\. El cierre de tu día está en «Mi cierre de hoy»\./);
  assert.match(m.html, /href="https:\/\/solu\.example\/mi-dia#cierre"/);
});
test("the email: in English for a person who reads SOLU in English", () => {
  const m = weekMail(input(), { name: "Laura Gómez", lang: "EN" }, { url: URL });
  assert.equal(m.subject, "SOLU: your week, January 18–22 · 2 of 3 objectives met · 2 deals won");
  order(m.text, "Laura, this week you won 2 deals", "Close my week", "YOUR OBJECTIVES", "YOUR MONDAY SESSION", "WHAT YOUR WEEK PRODUCED", "YOUR TIME BY FAMILY", "NEEDS YOUR ATTENTION", "OPPORTUNITIES", "WHAT YOU DID WELL, AND ONE IMPROVEMENT", "NEXT WEEK");
  assert.match(m.text, /- Deals won: 2 \(above\) · your average 1\.1/);
  assert.match(m.text, /goal for January 12, 9 so far/);
  assert.ok(!/[¿¡«»]/.test(m.text.replace(/“[^”]*”/g, "")), "no Spanish punctuation left in the English email");
  assert.match(m.html, /<html lang="en">/);
});
test("the email: without SOLU's address there are no links and no buttons, and it still reads whole", () => {
  const m = weekMail(input(), laura, { url: null });
  assert.ok(!m.html.includes("<a "));
  assert.ok(!m.text.includes("http"));
  assert.ok(!m.text.includes("Cerrar mi semana:"));
  assert.match(m.text, /NECESITA TU ATENCIÓN/);
});
test("the email: what people typed is shown as text, never as markup", () => {
  const m = weekMail(input({ goals: [goal(`Llamar a <b>Ana</b> & "Luis"`, 0, 1)], attention: [item("x", "risk", "A<script>", "<img src=x onerror=1>", 0)] }), laura, { url: URL });
  assert.ok(!m.html.includes("<script>") && !m.html.includes("<img"));
  assert.ok(m.html.includes("Llamar a &lt;b&gt;Ana&lt;/b&gt; &amp; &quot;Luis&quot;"));
});
test("the email: built for Outlook and a phone — tables, inline styles, one column, no pictures, no scripts", () => {
  const m = weekMail(input(), laura, { url: URL });
  assert.ok(!/<img|<script|<style|<link|display:\s*flex|display:\s*grid/i.test(m.html));
  assert.match(m.html, /max-width:640px/);
  assert.match(m.html, /<meta name="viewport" content="width=device-width,initial-scale=1">/);
  // every mark of state carries its word
  for (const w of ["Cumplido", "Por confirmar", "Riesgo", "Atención", "Bien", "Una mejora"]) assert.ok(m.html.includes(`>${w}</span>`), `the mark «${w}» has no word`);
});

test("the email: «Lo que recibe tu líder» only while someone receives the person's report, with who, when and what it never includes", () => {
  assert.ok(!weekMail(input(), laura, { url: URL }).text.includes("LO QUE RECIBE TU LÍDER"));
  assert.ok(!weekMail(input({ leaderReport: { names: [], gerencia: false, day: "2027-01-25", path: "/x" } }), laura, { url: URL }).text.includes("LO QUE RECIBE TU LÍDER"));
  const m = weekMail(input({ leaderReport: { names: ["Carlos Ruiz"], gerencia: true, day: "2027-01-25", path: "/mi-plan/informe-equipo/persona/u1" } }), laura, { url: URL });
  assert.match(m.text, /LO QUE RECIBE TU LÍDER\n.*Carlos Ruiz y Gerencia reciben el informe semanal del equipo, que incluye tu semana\./);
  assert.match(m.text, /lun(es)?\.? 25/i);
  assert.match(m.text, /No incluye tu agenda, tus bloques, ni lo que escribes/);
  assert.ok(m.text.includes(`Ver lo que reciben de mí: ${URL}/mi-plan/informe-equipo/persona/u1`));
  assert.ok(m.html.includes(`href="${URL}/mi-plan/informe-equipo/persona/u1"`));
  const one = weekMail(input({ leaderReport: { names: [], gerencia: true, day: "2027-01-26", path: "/x" } }), { name: "Laura Gómez", lang: "EN" }, { url: null });
  assert.match(one.text, /Management receives the team's weekly report, which includes your week\./);
  assert.ok(!one.text.includes("See what they receive about me:"));
});

console.log(passed ? `\n${passed} passed` : "");
