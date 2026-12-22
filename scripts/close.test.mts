// Mi día, Part 4 «Cierres»: what the closing of the day counts, the moves offered for tomorrow and the improvement
// opportunities of the week (src/lib/close-rules.ts).
// Run: npm run test:close
import assert from "node:assert/strict";
import { CLOSE_RULES, familyRows, pickTomorrow, tallyDay, versusAvg, weekInsights, weeksBack, type MoveIn, type OutcomeKey, type WeekFacts } from "../src/lib/close-rules";
import type { Family } from "../src/lib/week-rules";

let passed = 0;
const test = (name: string, f: () => void) => { try { f(); passed++; } catch (e) { console.error(`FAIL ${name}\n  ${(e as Error).message}`); process.exitCode = 1; } };

const fam = (o: Partial<Record<Family, number>> = {}): Record<Family, number> => ({ FUTURO: 0, CONVERTIR: 0, CUMPLIR: 0, CAJA: 0, RECURSOS: 0, ...o });
const outs = (o: Partial<Record<OutcomeKey, number>> = {}): Record<OutcomeKey, number> => ({ needs: 0, proposals: 0, presentations: 0, decisions: 0, won: 0, esagara: 0, deliveries: 0, invoiced: 0, collected: 0, ...o });
const facts = (o: Partial<WeekFacts> = {}): WeekFacts => ({ plannedBy: fam(), realBy: fam(), realTotal: 0, unplannedReal: 0, bufferPct: 20, moved: 0, outcomes: outs(), avg: null, pace: [], channels: [], ...o });
const allText = (xs: { fact: { es: string; en: string }; ask: { es: string; en: string } }[]) => xs.map((x) => `${x.fact.es} ${x.ask.es} ${x.fact.en} ${x.ask.en}`).join(" ");

test("the day: planned counts the blocks moved away; executed leaves out «No fue necesario»; unplanned work is apart (§23)", () => {
  const b = (id: string, done: boolean, result: string | null, unplanned = false, minutes = 60) => ({ id, done, result, unplanned, minutes });
  const t = tallyDay([b("a", true, "DONE"), b("b", true, "ADVANCED"), b("c", true, "UNNEEDED"), b("d", false, null), b("e", true, "DONE", true, 30)], 2, 200);
  assert.deepEqual(t, { planned: 6, executed: 2, unneeded: 1, moved: 2, open: 1, unplanned: 1, plannedMin: 240, real: 200 });
  assert.deepEqual(tallyDay([], 0, 0), { planned: 0, executed: 0, unneeded: 0, moved: 0, open: 0, unplanned: 0, plannedMin: 0, real: 0 });
});

const mv = (key: string, o: Partial<MoveIn> = {}): MoveIn => ({ key, kind: "sug", title: key, detail: "", family: "CONVERTIR", tone: "info", in: null, start: null, href: null, ...o });

test("tomorrow: risk due first, then tomorrow's blocks by hour, then the rest due; five at most (§23)", () => {
  const blocks = [mv("b2", { kind: "block", start: 600, in: 1 }), mv("b1", { kind: "block", start: 480, in: 1, family: "FUTURO" })];
  const sugs = [mv("late", { tone: "info", in: 5 }), mv("attn", { tone: "attn", in: 1 }), mv("risk", { tone: "risk", in: 0 }), mv("nodate", { tone: "attn" }), mv("info-nodate"), mv("risk2", { tone: "risk", in: 1 })];
  const picks = pickTomorrow(blocks, sugs, 1);
  assert.deepEqual(picks.map((p) => p.key), ["risk", "risk2", "b1", "b2", "attn"]);
  assert.ok(picks.length <= CLOSE_RULES.tomorrowMax);
});

test("tomorrow: on a Friday the gap is three days, so Monday's matters count as due", () => {
  const picks = pickTomorrow([], [mv("mon", { tone: "attn", in: 3 }), mv("tue", { tone: "attn", in: 4 })], 3);
  assert.deepEqual(picks.map((p) => p.key), ["mon"]);
});

test("tomorrow: when nothing builds the future, one future move takes the last place that is not a risk", () => {
  const sugs = [mv("r1", { tone: "risk", in: 0 }), mv("a1", { tone: "attn", in: 1 }), mv("a2", { tone: "attn", in: 1 }), mv("a3", { tone: "attn", in: 1 }), mv("a4", { tone: "attn", in: 1 }), mv("quiet", { family: "FUTURO", tone: "info" })];
  const picks = pickTomorrow([], sugs, 1);
  assert.equal(picks.length, 5);
  assert.ok(picks.some((p) => p.key === "quiet"), "a future move is offered");
  assert.ok(picks.some((p) => p.key === "r1"), "the risk stays");
  assert.ok(!picks.some((p) => p.key === "a4"), "the last non-risk gave its place");
  // with room left, it is simply added
  assert.deepEqual(pickTomorrow([], [mv("a", { tone: "attn", in: 1 }), mv("f", { family: "FUTURO" })], 1).map((p) => p.key), ["a", "f"]);
  // and nothing changes when the future is already there
  assert.deepEqual(pickTomorrow([mv("fb", { kind: "block", family: "FUTURO", start: 480 })], [mv("f2", { family: "FUTURO" })], 1).map((p) => p.key), ["fb"]);
});

test("averages: the person's own weeks, eight at most; none for a new person", () => {
  const w = new Date("2026-12-21T00:00:00Z");
  assert.equal(weeksBack(w, new Date("2025-01-01T00:00:00Z")), 8);
  assert.equal(weeksBack(w, new Date("2026-12-01T00:00:00Z")), 2);
  assert.equal(weeksBack(w, new Date("2026-12-20T00:00:00Z")), 0);
  assert.equal(versusAvg(4, 2), "up");
  assert.equal(versusAvg(1, 2), "down");
  assert.equal(versusAvg(2, 2.2), "same");
  assert.equal(versusAvg(3, null), null);
  assert.equal(versusAvg(1, 0), "up");
});

test("R1: little time building the future, with fewer new Needs than usual, asks whether to protect two blocks (§26 example)", () => {
  const x = weekInsights(facts({ realTotal: 1500, realBy: fam({ FUTURO: 120, CONVERTIR: 900, CUMPLIR: 480 }), outcomes: outs({ needs: 1 }), avg: outs({ needs: 3 }) }));
  const r = x.find((i) => i.key === "future-share")!;
  assert.ok(r, "R1 fires");
  assert.match(r.fact.es, /Dedicaste 8 % de tu tiempo a construir futuro\. Tu generación de nuevas Necesidades viene por debajo de tu promedio/);
  assert.match(r.ask.es, /^¿Valdría la pena proteger dos bloques/);
  assert.deepEqual(r.act, { kind: "protect", family: "FUTURO", activity: null });
  // with enough Needs, only the share is told; with too little real time, nothing at all
  assert.doesNotMatch(weekInsights(facts({ realTotal: 1500, realBy: fam({ FUTURO: 120 }), outcomes: outs({ needs: 4 }), avg: outs({ needs: 3 }) })).find((i) => i.key === "future-share")!.fact.es, /promedio/);
  assert.equal(weekInsights(facts({ realTotal: 200, realBy: fam({ FUTURO: 0 }) })).length, 0);
});

test("R6: a channel that brings clearly more Needs is recognised, and the question offers more of it", () => {
  const x = weekInsights(facts({ channels: [{ key: "visitas", contacts: 10, needs: 4 }, { key: "llamadas", contacts: 20, needs: 2 }, { key: "correos", contacts: 3, needs: 3 }] }));
  const r = x.find((i) => i.key === "channel-visitas")!;
  assert.ok(r);
  assert.equal(r.kind, "good");
  assert.match(r.fact.es, /Tus visitas presenciales están generando más Necesidades que otros canales: 40 % .* frente a 10 % de tus llamadas/);
  assert.match(r.ask.es, /^¿Valdría la pena proteger dos bloques adicionales de visitas presenciales/);
  // too few contacts, or channels too close, say nothing
  assert.equal(weekInsights(facts({ channels: [{ key: "visitas", contacts: 4, needs: 3 }, { key: "llamadas", contacts: 20, needs: 2 }] })).length, 0);
  assert.equal(weekInsights(facts({ channels: [{ key: "visitas", contacts: 10, needs: 2 }, { key: "llamadas", contacts: 10, needs: 2 }] })).length, 0);
});

test("R3: an activity taking longer per block than its own average (§26 example: localización)", () => {
  const x = weekInsights(facts({ pace: [{ key: "localizacion", es: "La localización", en: "Locating", now: 80, nowBlocks: 3, before: 60, beforeBlocks: 6 }] }));
  assert.match(x[0].fact.es, /Tus bloques de «La localización» están tomando 33 % más tiempo que tu promedio \(1 h 20 por bloque frente a 1 h\)/);
  assert.equal(weekInsights(facts({ pace: [{ key: "localizacion", es: "L", en: "L", now: 80, nowBlocks: 1, before: 60, beforeBlocks: 6 }] })).length, 0, "one block is not a pattern");
  assert.equal(weekInsights(facts({ pace: [{ key: "localizacion", es: "L", en: "L", now: 70, nowBlocks: 3, before: 60, beforeBlocks: 6 }] })).length, 0, "17 % more is within the usual");
});

test("R2, R4, R5: more real time than planned, unplanned work over the reserve, many reschedules", () => {
  const x = weekInsights(facts({ plannedBy: fam({ CUMPLIR: 120 }), realBy: fam({ FUTURO: 200, CUMPLIR: 300, CONVERTIR: 300 }), realTotal: 800, unplannedReal: 240, bufferPct: 20, moved: 5 }));
  assert.deepEqual(x.map((i) => i.key), ["over-CUMPLIR", "unplanned", "moved"]);
  assert.match(x[0].fact.es, /Cumplir tomó 3 h más de lo que planeaste \(5 h frente a 2 h\)/);
  assert.match(x[1].fact.es, /El trabajo no planeado ocupó 30 % de tu tiempo; tu reserva para urgencias es 20 %/);
  assert.deepEqual(x[1].act, { kind: "reserve" });
  assert.match(x[2].fact.es, /Reprogramaste 5 bloques esta semana/);
});

test("R7 and the order: recognition first, three at most", () => {
  const x = weekInsights(facts({ plannedBy: fam({ CUMPLIR: 120 }), realBy: fam({ CUMPLIR: 300, CONVERTIR: 300 }), realTotal: 600, unplannedReal: 180, moved: 5, outcomes: outs({ needs: 5 }), avg: outs({ needs: 2.5 }) }));
  assert.equal(x.length, CLOSE_RULES.maxInsights);
  assert.equal(x[0].key, "above-needs");
  assert.match(x[0].fact.es, /Necesidades generadas: 5, por encima de tu promedio de 2,5/);
  assert.match(x[0].ask.es, /^¿Qué hiciste distinto/);
});

test("the tone (§27): every opportunity ends in a question, and no order or blame words are used", () => {
  const x = weekInsights(facts({
    plannedBy: fam({ CUMPLIR: 120 }), realBy: fam({ FUTURO: 30, CUMPLIR: 300, CONVERTIR: 300 }), realTotal: 630, unplannedReal: 200, moved: 6, outcomes: outs({ needs: 0, won: 3 }), avg: outs({ needs: 2, won: 1 }),
    pace: [{ key: "localizacion", es: "La localización", en: "Locating", now: 100, nowBlocks: 3, before: 60, beforeBlocks: 5 }],
    channels: [{ key: "reuniones", contacts: 10, needs: 5 }, { key: "correos", contacts: 10, needs: 1 }],
  }));
  assert.ok(x.length > 0);
  for (const i of x) { assert.match(i.ask.es, /^¿.*\?$/); assert.match(i.ask.en, /\?$/); }
  assert.doesNotMatch(allText(x), /\b(debes|deberías|tienes que|falla|fallaste|mal|incumpl\w*|must|should have|failed|bad)\b/i);
});

test("the chart rows: only families with time on either side", () => {
  assert.deepEqual(familyRows(fam({ FUTURO: 60 }), fam({ CAJA: 30 })).map((r) => r.k), ["FUTURO", "CAJA"]);
});

console.log(process.exitCode ? `close-rules: ${passed} passed, some failed` : `close-rules: ${passed} checks passed`);
