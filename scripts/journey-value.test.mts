// Mi día & Mi semana, Part 6 «Camino de valor» (owner's document §32): the four stages and sixteen steps, the step
// each open Need stands at, what each step adds up to and the notes worth a look (src/lib/value-journey-rules.ts).
// Run: npm run test:journey
import assert from "node:assert/strict";
import {
  JSTAGES, JSTEPS, NEED_STEPS, STEP_KEYS, STEP_SIDE, askOf, journeyNotes, journeySums, needStep, oursNow, stepName, stepsOf, weekText, daysSince, isStep,
  type JContext, type JNeed, type NeedFacts,
} from "../src/lib/value-journey-rules";

let passed = 0;
const test = (name: string, f: () => void) => { try { f(); passed++; } catch (e) { console.error(`FAIL ${name}\n  ${(e as Error).message}`); process.exitCode = 1; } };

const none: NeedFacts = {
  result: false, located: false, costed: false, priced: false, presented: false, decided: false, poAccepted: false, bought: false,
  arrived: false, dispatched: false, delivered: false, receipt: false, invoiced: false, confirmed: false, collected: false,
};
const facts = (o: Partial<NeedFacts> = {}): NeedFacts => ({ ...none, ...o });
/** Everything done up to and including `k` (in the journey's order). */
const upTo = (k: keyof NeedFacts): NeedFacts => {
  const order: (keyof NeedFacts)[] = ["result", "located", "costed", "priced", "presented", "decided", "poAccepted", "bought", "arrived", "dispatched", "delivered", "receipt", "invoiced", "confirmed", "collected"];
  return Object.fromEntries(order.map((x, n) => [x, n <= order.indexOf(k)])) as NeedFacts;
};
const need = (id: string, step: JNeed["step"], amount = 0, o: Partial<JNeed> = {}): JNeed => ({ id, step, amount, esagara: null, ask: null, days: null, ...o });
const ctx = (o: Partial<JContext> = {}): JContext => ({ es: true, mine: true, explorations: 1, futures: 0, contactedNoNeed: 0, usefulContacts: 3, week: { FUTURO: 60, CONVERTIR: 60, CUMPLIR: 60, CAJA: 60 }, weekTotal: 240, ...o });

test("the owner's four stages and sixteen steps, in the owner's order and words (§32)", () => {
  assert.deepEqual(JSTAGES.map((s) => s.name.es), ["Crear futuro", "Convertir", "Cumplir", "Convertir en caja"]);
  assert.equal(STEP_KEYS.length, 16);
  assert.deepEqual(stepsOf("FUTURO").map((s) => stepName(s, true)), ["Explorar", "Contactar", "Necesidad"]);
  assert.deepEqual(stepsOf("CONVERTIR").map((s) => stepName(s, true)), ["Localizar", "Liquidar", "Cotizar", "Presentar", "Decidir"]);
  assert.deepEqual(stepsOf("CUMPLIR").map((s) => stepName(s, true)), ["OC", "Comprar", "Transportar", "Despachar", "Entregar"]);
  assert.deepEqual(stepsOf("CAJA").map((s) => stepName(s, true)), ["MIGO", "Facturar", "Confirmar"]);
  for (const k of STEP_KEYS) {
    assert.ok(JSTEPS[k].what.es && JSTEPS[k].what.en && JSTEPS[k].ask.es.startsWith("¿") && JSTEPS[k].ask.en.endsWith("?"), k);
  }
  // A Need can stand at 14 of them: Explorar and Contactar come before there is a Need.
  assert.equal(NEED_STEPS.length, 14);
  assert.ok(isStep("decidir") && !isStep("explorar") && !isStep("caja") && !isStep(undefined));
});

test("a Need stands at the first step not done", () => {
  assert.equal(needStep(facts()), "necesidad");
  assert.equal(needStep(upTo("result")), "localizar");
  assert.equal(needStep(upTo("located")), "liquidar");
  assert.equal(needStep(upTo("costed")), "cotizar");
  assert.equal(needStep(upTo("priced")), "presentar");
  assert.equal(needStep(upTo("presented")), "decidir");
  assert.equal(needStep(upTo("decided")), "oc");
  assert.equal(needStep(upTo("poAccepted")), "comprar");
  assert.equal(needStep(upTo("bought")), "transportar");
  assert.equal(needStep(upTo("arrived")), "despachar");
  assert.equal(needStep(upTo("dispatched")), "entregar");
  assert.equal(needStep(upTo("delivered")), "migo");
  assert.equal(needStep(upTo("receipt")), "facturar");
  assert.equal(needStep(upTo("invoiced")), "confirmar");
});

test("past Confirmar it waits for the payment, and once nothing is left to collect it has finished the journey", () => {
  assert.equal(needStep(upTo("confirmed")), "caja");
  assert.equal(needStep(upTo("collected")), "cobrada");
});

test("a step a later fact proves happened is skipped, as «Sin registrar» on the Need page", () => {
  // Presented without a written result, location or cost (older Needs): it waits for the customer's decision.
  assert.equal(needStep(facts({ presented: true })), "decidir");
  // Delivered with nothing recorded before it: the customer's goods-receipt number is next.
  assert.equal(needStep(facts({ delivered: true })), "migo");
  // A written result alone does not skip anything after it.
  assert.equal(needStep(facts({ result: true, presented: false })), "localizar");
});

test("each step and each stage add up on their own; the bars are measured against the largest step", () => {
  const xs = [
    need("a", "decidir", 50000, { esagara: 12000, ask: "now", days: 9 }),
    need("b", "decidir", 30000, { ask: "wait", days: 20 }),
    need("c", "cotizar", 8000, { esagara: 2000, ask: "late", days: 3 }),
    need("d", "entregar", 20000, { esagara: 5000, ask: "risk", days: 40 }),
    need("e", "necesidad", 0, { ask: "now", days: 1 }),
    need("f", "caja", 9000), need("g", "cobrada", 4000),
  ];
  const s = journeySums(xs);
  assert.deepEqual([s.steps.decidir.n, s.steps.decidir.usd, s.steps.decidir.ours, s.steps.decidir.oldest], [2, 80000, 1, 20]);
  assert.deepEqual([s.steps.decidir.esagara, s.steps.decidir.withCost], [12000, 1]);
  assert.deepEqual([s.stages.CONVERTIR.n, s.stages.CONVERTIR.usd, s.stages.CONVERTIR.ours, s.stages.CONVERTIR.esagara], [3, 88000, 2, 14000]);
  assert.deepEqual([s.stages.CUMPLIR.n, s.stages.CUMPLIR.ours], [1, 1]);
  assert.deepEqual([s.stages.FUTURO.n, s.stages.FUTURO.usd], [1, 0]);
  // Waiting for the payment and collected stay out of the steps: they are the end of the journey, not a step.
  assert.equal(s.stages.CAJA.n, 0);
  assert.equal(s.maxUsd, 80000);
  assert.ok(oursNow("now") && oursNow("late") && oursNow("risk") && !oursNow("wait") && !oursNow("later") && !oursNow(null));
});

test("a Need with no movement noted takes the colour of whose step it is; anything noted wins", () => {
  assert.equal(askOf(null, "comprar"), "now");
  assert.equal(askOf(null, "facturar"), "now");
  assert.equal(askOf(null, "transportar"), "wait");
  assert.equal(askOf(null, "confirmar"), "wait");
  assert.equal(askOf("late", "transportar"), "late");
  assert.equal(askOf("wait", "comprar"), "wait");
  assert.equal(askOf(null, "caja"), null);
  assert.deepEqual(NEED_STEPS.filter((s) => STEP_SIDE[s] === "them"), ["decidir", "transportar", "entregar", "migo", "confirmar"]);
});

test("notes: where most value waits for a step of ours, with the step's question", () => {
  const s = journeySums([need("a", "decidir", 50000, { ask: "now" }), need("b", "decidir", 30000, { ask: "wait" }), need("c", "cotizar", 90000, { ask: "wait" })]);
  const n = journeyNotes(s, ctx());
  assert.equal(n[0].key, "value");
  assert.equal(n[0].step, "decidir");
  assert.equal(n[0].fact, "En «Decidir» hay USD 80.000 en 2 Necesidades; 1 espera un paso nuestro.");
  assert.equal(n[0].ask, "¿Qué necesita el cliente para decidir?");
  const en = journeyNotes(s, ctx({ es: false }));
  assert.equal(en[0].fact, "«Decide» holds USD 80,000 in 2 Needs; 1 waits for a step of ours.");
});

test("notes: a stage with work of ours and no hours of its family in the viewer's week", () => {
  const s = journeySums([need("d", "entregar", 20000, { ask: "now" })]);
  const n = journeyNotes(s, ctx({ week: { FUTURO: 120, CONVERTIR: 120, CUMPLIR: 0, CAJA: 0 } }));
  const gap = n.find((x) => x.key === "week-gap")!;
  assert.equal(gap.fact, "En «Cumplir» 1 Necesidad espera un paso nuestro, y tu semana no tiene horas de «Cumplir».");
  assert.equal(gap.ask, "¿Cuándo podrías reservarle un bloque?");
  assert.equal(gap.href, "/mi-plan");
  // An empty week says it once, not once per stage.
  const empty = journeyNotes(s, ctx({ week: { FUTURO: 0, CONVERTIR: 0, CUMPLIR: 0, CAJA: 0 }, weekTotal: 0 }));
  assert.deepEqual(empty.map((x) => x.key), ["value", "week-empty"]);
  assert.match(empty[1].fact, /^Tu semana todavía no tiene bloques, y 1 Necesidad espera un paso nuestro\.$/);
  // Building the future is never a «gap» note: it has its own note when nothing is in sight.
  const fut = journeyNotes(journeySums([need("e", "necesidad", 0, { ask: "now" })]), ctx({ week: { FUTURO: 0, CONVERTIR: 60, CUMPLIR: 0, CAJA: 0 }, weekTotal: 60 }));
  assert.ok(!fut.some((x) => x.key === "week-gap"));
  // Without the week (not read), no time notes.
  assert.ok(!journeyNotes(s, ctx({ week: null })).some((x) => x.key.startsWith("week")));
});

test("notes: customers contacted with no Need yet, and no future in sight; never more than three", () => {
  const s = journeySums([]);
  const c = journeyNotes(s, ctx({ contactedNoNeed: 4 }));
  assert.equal(c[0].fact, "4 clientes tuvieron un contacto útil en los últimos 30 días y todavía no tienen una Necesidad abierta.");
  assert.equal(c[0].ask, "¿Qué podrían necesitar?");
  const one = journeyNotes(s, ctx({ contactedNoNeed: 1 }));
  assert.equal(one[0].fact, "1 cliente tuvo un contacto útil en los últimos 30 días y todavía no tiene una Necesidad abierta.");
  const f = journeyNotes(s, ctx({ explorations: 0, futures: 0, usefulContacts: 0 }));
  assert.equal(f[0].key, "future");
  assert.equal(f[0].fact, "No tienes exploraciones abiertas, proyectos futuros ni contactos útiles en los últimos 30 días.");
  assert.equal(f[0].ask, "¿Qué futuro necesito construir esta semana?");
  assert.match(journeyNotes(s, ctx({ mine: false, explorations: 0, futures: 0, usefulContacts: 0 }))[0].fact, /^No hay exploraciones/);
  const many = journeyNotes(journeySums([need("a", "decidir", 1, { ask: "now" }), need("d", "entregar", 1, { ask: "now" })]),
    ctx({ week: { FUTURO: 60, CONVERTIR: 60, CUMPLIR: 0, CAJA: 0 }, contactedNoNeed: 2, explorations: 0, futures: 0, usefulContacts: 0 }));
  assert.deepEqual(many.map((x) => x.key), ["value", "week-gap", "contacts"]);
});

test("notes: nothing to say when no Need waits for us and there is future in sight", () => {
  assert.deepEqual(journeyNotes(journeySums([need("b", "decidir", 30000, { ask: "wait" })]), ctx()), []);
});

test("coach tone: every note is a fact and a question, with no blame words", () => {
  const s = journeySums([need("a", "decidir", 5, { ask: "late" }), need("d", "entregar", 5, { ask: "now" })]);
  const all = [
    ...journeyNotes(s, ctx({ contactedNoNeed: 2 })), ...journeyNotes(s, ctx({ week: { FUTURO: 0, CONVERTIR: 0, CUMPLIR: 0, CAJA: 0 }, weekTotal: 0 })),
    ...journeyNotes(journeySums([]), ctx({ explorations: 0, futures: 0, usefulContacts: 0, es: false })),
  ];
  for (const x of all) {
    assert.match(x.ask, /^¿.*\?$|^[A-Z].*\?$/);
    assert.doesNotMatch(`${x.fact} ${x.ask}`, /debes|deberías|culpa|fall(a|aste)|should have|failed|fault|incumpl/i);
  }
});

test("helpers: the week line and days since the last recorded step", () => {
  assert.equal(weekText(390, true), "Tu semana: 6 h 30");
  assert.equal(weekText(0, true), "Tu semana: 0 h");
  assert.equal(weekText(45, false), "Your week: 45 min");
  const now = new Date("2026-12-22T00:00:00Z");
  assert.equal(daysSince(new Date("2026-12-12T15:00:00Z"), now), 9);
  assert.equal(daysSince(new Date("2026-12-23T10:00:00Z"), now), 0);
  assert.equal(daysSince(null, now), null);
});

console.log(`${passed} tests passed${process.exitCode ? " (with failures)" : ""}`);
