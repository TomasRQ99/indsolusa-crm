// Mi día, Part 3 «Voz»: reading what was said without the AI, and cleaning what the AI proposes (src/lib/voice-rules.ts).
// Run: npm run test:voice
import assert from "node:assert/strict";
import { cleanSaid, dateWord, findNext, findPending, findResult, findWorked, matchBlock, readLocally, saidNote } from "../src/lib/voice-rules";
import { plannedVsReal } from "../src/lib/day-rules";

let passed = 0;
const test = (name: string, f: () => void) => { try { f(); passed++; } catch (e) { console.error(`FAIL ${name}\n  ${(e as Error).message}`); process.exitCode = 1; } };
const MON = "2026-12-21"; // a Monday
const DOC = "Trabajé una hora y media con la propuesta de Colanta. Encontré fabricante directo. Falta freight. Mañana debo confirmar con proveedor.";

test("the time said inside a sentence, in words or in figures (document §18-C)", () => {
  const cases: [string, number | null][] = [
    [DOC, 90], ["Estuve una hora y veinte trabajando en esta cotización.", 80], ["media hora con el cliente", 30], ["le dediqué 45 minutos", 45],
    ["cuarenta y cinco minutos", 45], ["dos horas y cuarto en aduana", 135], ["1 h 15 en la liquidación", 75], ["1,5 horas", 90], ["tres cuartos de hora", 45],
    ["hora y media", 90], ["una hora", 60], ["I spent an hour and a half on it", 90], ["twenty minutes on the call", 20], ["two hours and 10 minutes", 130],
    ["llamé a Marta y le mandé la cotización", null], ["nos vemos a las 3 de la tarde", null], ["un cliente nuevo de Bogotá", null], ["", null],
  ];
  for (const [said, want] of cases) assert.equal(findWorked(said), want, said);
});

test("the day said in words, counted from today (a Monday); «esta mañana» is a time of day, not tomorrow", () => {
  const cases: [string, string | null][] = [
    ["mañana", "2026-12-22"], ["pasado mañana", "2026-12-23"], ["el jueves", "2026-12-24"], ["el lunes", "2026-12-28"], ["la próxima semana", "2026-12-28"],
    ["en 3 días", "2026-12-24"], ["hoy", MON], ["tomorrow", "2026-12-22"], ["on Friday", "2026-12-25"], ["esta mañana llamé a Marta", null], ["sin fecha", null],
  ];
  for (const [said, want] of cases) assert.equal(dateWord(said, MON), want, said);
});

test("the next move: the action after «debo», «quedé de», «tengo que»…, without the day words, and its day", () => {
  assert.deepEqual(findNext(DOC, MON), { next: "Confirmar con proveedor", nextOn: "2026-12-22" });
  assert.deepEqual(findNext("Quedé de enviarle la garantía el jueves.", MON), { next: "Enviarle la garantía", nextOn: "2026-12-24" });
  assert.deepEqual(findNext("I need to call Marta tomorrow.", MON), { next: "Call Marta", nextOn: "2026-12-22" });
  assert.deepEqual(findNext("El cliente sigue sin responder.", MON), { next: "", nextOn: null });
});

test("what is still missing", () => {
  assert.equal(findPending(DOC), "Freight");
  assert.equal(findPending("Nos falta la ficha técnica del motor."), "La ficha técnica del motor");
  assert.equal(findPending("No hizo falta."), "");
});

test("what changed, by the words said; a next move alone means «Avanzó»", () => {
  assert.equal(findResult(DOC, true), "ADVANCED");
  assert.equal(findResult("Terminé la liquidación.", false), "DONE");
  assert.equal(findResult("Quedo esperando la respuesta del proveedor.", false), "WAITING");
  assert.equal(findResult("Al final no fue necesario.", false), "UNNEEDED");
  assert.equal(findResult("Lo paso para el jueves.", false), "MOVED");
  assert.equal(findResult("Estoy trabado con la aduana.", false), "BLOCKED");
  assert.equal(findResult("Hay que decidir si vamos con el fabricante.", false), "DECISION");
  assert.equal(findResult("Estuve 40 minutos.", false), null);
  assert.equal(findResult("Estuve 40 minutos.", true), "ADVANCED");
});

test("the block spoken about: a Need code wins, then the most words shared; a tie is nobody", () => {
  const blocks = [{ id: "a", title: "Propuesta Colanta" }, { id: "b", title: "Cartera Bimbo", account: "Bimbo de Colombia" }, { id: "c", title: "Motor de la línea 3", code: "J-2612-0008" }];
  assert.equal(matchBlock(DOC, blocks), "a");
  assert.equal(matchBlock("Llamé a Bimbo por la cartera", blocks), "b");
  assert.equal(matchBlock("Avancé en la J-2612-0008", blocks), "c");
  assert.equal(matchBlock("Estuve en una reunión interna", blocks), null);
  assert.equal(matchBlock("Colanta y Bimbo", [{ id: "x", title: "Colanta" }, { id: "y", title: "Bimbo" }]), null);
  // Found in the browser test: «una hora y media» tied «Llamada sin hora» with «motor», so nobody was chosen.
  assert.equal(matchBlock("Una hora y media con la propuesta del motor. Mañana debo confirmar.", [{ id: "m", title: "Motor hoy", account: "Panorama B" }, { id: "s", title: "Llamada sin hora" }, { id: "w", title: "Cartera de la semana" }]), "m");
});

test("the document's example, read without the AI (§19): 1 h 30, «Avanzó», the achievement, what is missing, tomorrow's move", () => {
  const s = readLocally(DOC, MON, [{ id: "a", title: "Propuesta Colanta" }]);
  assert.equal(s.taskId, "a");
  assert.equal(s.minutes, 90);
  assert.equal(s.result, "ADVANCED");
  assert.equal(s.outcome, "Encontré fabricante directo");
  assert.equal(s.pending, "Freight");
  assert.equal(s.next, "Confirmar con proveedor");
  assert.equal(s.nextOn, "2026-12-22");
  assert.equal(s.title, "");
});

test("work that was not planned gets a name from what was said, and a block given wins over any match", () => {
  const s = readLocally("Estuve 40 minutos con un cliente de Colanta que llamó por un reclamo. Quedé de enviarle la garantía mañana.", MON, []);
  assert.equal(s.taskId, null);
  assert.equal(s.title, "Un cliente de Colanta que llamó por un reclamo");
  assert.equal(s.minutes, 40);
  assert.equal(s.result, "ADVANCED");
  assert.deepEqual([s.next, s.nextOn], ["Enviarle la garantía", "2026-12-22"]);
  assert.equal(readLocally("Trabajé una hora y media con la propuesta del motor.", MON, []).title, "La propuesta del motor");
  assert.equal(readLocally("Terminé la liquidación", MON, [], "fixed").taskId, "fixed");
  assert.equal(readLocally("Terminé la liquidación", MON, []).result, "DONE");
});

test("what the AI proposes is clamped to what SOLU accepts", () => {
  const raw = { blockId: "zz", title: "x".repeat(200), family: "OTRA", activity: "llamadas", link: "Colanta", minutes: 2000, result: "MOVED", outcome: "ok", pending: "", next: "algo", nextOn: "mañana", moveTo: "2026-12-24", moveTime: "25:00" };
  const s = cleanSaid(raw, { blocks: ["a"] });
  assert.equal(s.taskId, null);
  assert.equal(s.title.length, 80);
  assert.equal(s.family, null);
  assert.equal(s.activity, null);
  assert.equal(s.minutes, null);
  assert.equal(s.next, "");
  assert.equal(s.nextOn, null);
  assert.equal(s.moveTo, "2026-12-24");
  assert.equal(s.moveTime, null);
  const ok = cleanSaid({ ...raw, blockId: "a", family: "FUTURO", minutes: 90, result: "ADVANCED", nextOn: "2026-12-22", moveTime: "10:00" }, { blocks: ["a"] });
  assert.deepEqual([ok.taskId, ok.title, ok.family, ok.minutes, ok.next, ok.nextOn, ok.moveTo], ["a", "", null, 90, "algo", "2026-12-22", null]);
  const unplanned = cleanSaid({ ...raw, blockId: null, family: "FUTURO", activity: "llamadas", result: "" }, { blocks: ["a"] });
  assert.deepEqual([unplanned.family, unplanned.activity, unplanned.result], ["FUTURO", "llamadas", null]);
  assert.equal(cleanSaid({ ...raw, blockId: "a" }, { blocks: [], fixed: "f" }).taskId, "f");
});

test("the note a confirmed reading leaves, and «No planeado» instead of the planned time", () => {
  assert.equal(saidNote("Fabricante directo encontrado", "Freight", true), "Fabricante directo encontrado · Pendiente: Freight");
  assert.equal(saidNote("", "", true), "");
  assert.equal(saidNote("Found it", "Freight", false), "Found it · Missing: Freight");
  assert.equal(plannedVsReal(null, 40, true), "No planeado · Real: 40 min");
  assert.equal(plannedVsReal(null, 0, false), "Not planned · Actual: not recorded");
  assert.equal(plannedVsReal(60, 85, true), "Planeado: 1 h · Real: 1 h 25");
});

console.log(process.exitCode ? `voice-rules: ${passed} passed, some failed` : `voice-rules: ${passed} checks passed`);
