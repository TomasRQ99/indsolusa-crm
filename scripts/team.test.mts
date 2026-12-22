// Mi día & Mi semana, Part 5 «Líder, Dirección y Gerencia»: the leader's flags, the team totals, what SOLU could
// automate and where time is lost (src/lib/team-week-rules.ts).
// Run: npm run test:team
import assert from "node:assert/strict";
import {
  activityRows, automationInsights, AUTOMATION_CANDIDATES, emptyFam, opsMinutes, orgShares, shareOf, TEAM_RULES, teamFlags, teamTotals, wasteLines,
  type FamMinutes, type PersonLoad, type TimeEntry, type TopDeal,
} from "../src/lib/team-week-rules";
import { ACTIVITIES, FAMILIES, type Family } from "../src/lib/week-rules";

let passed = 0;
const test = (name: string, f: () => void) => { try { f(); passed++; } catch (e) { console.error(`FAIL ${name}\n  ${(e as Error).message}`); process.exitCode = 1; } };

const fam = (o: Partial<FamMinutes> = {}): FamMinutes => ({ ...emptyFam(), ...o });
const person = (id: string, o: Partial<PersonLoad> = {}): PersonLoad => {
  const byFamily = o.byFamily ?? fam();
  const scheduled = o.scheduled ?? Object.values(byFamily).reduce((s, v) => s + v, 0);
  return { id, name: id, available: 1920, scheduled, reserve: 384, free: 0, over: 0, reserveUsed: 0, byFamily, awayDays: 0, outlook: "off", ...o, ...{ byFamily, scheduled } };
};
const deal = (id: string, esagara: number, minutes = 0): TopDeal => ({ dealId: id, code: `J-${id}`, account: `Cliente ${id}`, esagara, minutes });
const kinds = (fs: { key: string }[]) => fs.map((f) => f.key);
const allText = (xs: { fact: { es: string; en: string }; ask: { es: string; en: string } }[]) => xs.map((x) => `${x.fact.es} ${x.ask.es} ${x.fact.en} ${x.ask.en}`).join(" ");

test("over capacity: the fact names the hours and the question asks what could move (§28 «persona saturada»)", () => {
  const f = teamFlags([person("Ana", { byFamily: fam({ CONVERTIR: 1500, FUTURO: 600 }), available: 1800, over: 300 })], new Map(), true);
  assert.deepEqual(kinds(f), ["over:Ana"]);
  assert.match(f[0].fact.es, /Ana tiene comprometidas 35 h sobre 30 h disponibles esta semana\./);
  assert.match(f[0].ask.es, /^¿Hay algo de la semana de Ana que se pueda mover, delegar o acortar\?$/);
  assert.match(f[0].fact.en, /that week|this week/);
});

test("little future: under 15 % of the planned week asks about protecting time; 15–29 % says nothing (§28)", () => {
  const low = person("Bea", { byFamily: fam({ FUTURO: 60, CONVERTIR: 600 }) });
  const mid = person("Caro", { byFamily: fam({ FUTURO: 120, CONVERTIR: 480 }) });
  const f = teamFlags([low, mid], new Map(), true);
  assert.deepEqual(kinds(f), ["future:Bea"]);
  assert.match(f[0].fact.es, /Bea tiene 9 % de su semana planeada para construir futuro \(1 h de 11 h\)\./);
  assert.equal(f[0].ask.es, "¿Le ayudaría proteger tiempo para construir futuro?");
});

test("too much operational load: delivering + administration from 50 % of the planned week (§28)", () => {
  const p = person("Dani", { byFamily: fam({ CUMPLIR: 300, RECURSOS: 60, FUTURO: 120, CONVERTIR: 240 }) });
  const f = teamFlags([p], new Map(), true);
  assert.deepEqual(kinds(f), ["ops:Dani"]);
  assert.match(f[0].fact.es, /^El 50 % de la semana planeada de Dani es cumplir y administración \(6 h de 12 h\)\.$/);
  assert.match(f[0].ask.es, /otra persona, o SOLU/);
  assert.equal(opsMinutes(p.byFamily), 360);
});

test("good future is recognised first, only the best one, and only from 4 h planned", () => {
  const a = person("Eva", { byFamily: fam({ FUTURO: 300, CONVERTIR: 300 }) });   // 50 %
  const b = person("Fer", { byFamily: fam({ FUTURO: 180, CONVERTIR: 300 }) });   // 37 %
  const tiny = person("Gil", { byFamily: fam({ FUTURO: 10, CONVERTIR: 200 }) }); // 3.5 h planned: shares not read
  const over = person("Hugo", { byFamily: fam({ FUTURO: 200, CONVERTIR: 400 }), over: 60 });
  const f = teamFlags([a, b, tiny, over], new Map(), true);
  assert.deepEqual(kinds(f), ["good:Eva", "over:Hugo"]);
  assert.equal(f[0].kind, "good");
  assert.ok(tiny.scheduled < TEAM_RULES.minScheduled);
});

test("big deals without time: one, all, or some of the Top 5, with the deals to link (§28)", () => {
  const p = person("Ines", { byFamily: fam({ FUTURO: 120, CONVERTIR: 380 }) }); // 24 %: no other flag
  const one = teamFlags([p], new Map([["Ines", [deal("1", 900)]]]), true);
  assert.equal(one[0].key, "deals:Ines");
  assert.equal(one[0].fact.es, "El negocio más grande de Ines por Eságara no tiene tiempo esta semana.");
  assert.equal(one[0].ask.es, "¿Vale la pena reservarle tiempo?");
  const all = teamFlags([p], new Map([["Ines", [deal("1", 900), deal("2", 500)]]]), false);
  assert.equal(all[0].fact.es, "Ninguno de los 2 negocios más grandes de Ines por Eságara tiene tiempo en esa semana.");
  const some = teamFlags([p], new Map([["Ines", [deal("1", 900, 60), deal("2", 500), deal("3", 400)]]]), true);
  assert.equal(some[0].fact.es, "2 de los 3 negocios más grandes de Ines por Eságara no tienen tiempo esta semana.");
  assert.equal(some[0].ask.es, "¿Cuáles merecen tiempo protegido?");
  assert.deepEqual(some[0].deals!.map((d) => d.dealId), ["2", "3"]);
  assert.equal(teamFlags([p], new Map([["Ines", [deal("1", 900, 30)]]]), true).length, 0);
});

test("a week with no blocks asks to plan it together; a week with no working time says nothing", () => {
  const f = teamFlags([person("Juan"), person("Kim", { available: 0 })], new Map([["Kim", [deal("7", 300)]]]), true);
  assert.deepEqual(kinds(f), ["empty:Juan"]);
  assert.equal(f[0].fact.es, "Juan todavía no tiene bloques esta semana.");
  assert.equal(f[0].ask.es, "¿Conviene planearla juntos?");
  assert.equal(f[0].deals, undefined);
});

test("an empty week with big deals is one note, with the deals in it, not two", () => {
  const f = teamFlags([person("Luz")], new Map([["Luz", [deal("1", 900), deal("2", 400)]]]), true);
  assert.deepEqual(kinds(f), ["empty:Luz"]);
  assert.equal(f[0].fact.es, "Luz todavía no tiene bloques esta semana, y sus 2 negocios más grandes por Eságara esperan tiempo.");
  assert.equal(f[0].fact.en, "Luz has no blocks yet this week, and the 2 biggest deals by Eságara are waiting for time.");
  assert.deepEqual(f[0].deals!.map((d) => d.dealId), ["1", "2"]);
  const one = teamFlags([person("Luz")], new Map([["Luz", [deal("1", 900)]]]), false);
  assert.equal(one[0].fact.es, "Luz todavía no tiene bloques en esa semana, y su negocio más grande por Eságara espera tiempo.");
});

test("order: recognition, then over (most over first), deals, little future, operational load, empty weeks", () => {
  const people = [
    person("A", { byFamily: fam({ CUMPLIR: 400, FUTURO: 20 }) }),                 // ops + future
    person("B", { byFamily: fam({ FUTURO: 300, CONVERTIR: 200 }) }),               // good
    person("C", { byFamily: fam({ FUTURO: 200, CONVERTIR: 400 }), over: 30 }),     // over 30
    person("D", { byFamily: fam({ FUTURO: 200, CONVERTIR: 400 }), over: 120 }),    // over 120
    person("E"),                                                                    // empty
  ];
  const f = teamFlags(people, new Map([["C", [deal("9", 100)]]]), true);
  assert.deepEqual(kinds(f), ["good:B", "over:D", "over:C", "deals:C", "future:A", "ops:A", "empty:E"]);
});

test("the coach's tone: every flag is a fact and a question, with no blame words (§27)", () => {
  const people = [person("A", { byFamily: fam({ CUMPLIR: 400, FUTURO: 20 }), over: 60 }), person("B", { byFamily: fam({ FUTURO: 300, CONVERTIR: 200 }) }), person("E")];
  const f = teamFlags(people, new Map([["A", [deal("9", 100)]]]), true);
  for (const x of f) { assert.ok(x.ask.es.startsWith("¿") && x.ask.es.endsWith("?"), x.ask.es); assert.ok(x.ask.en.endsWith("?"), x.ask.en); }
  assert.doesNotMatch(allText(f), /debe|deberías|mal|culpa|fall[oó]|should|must|fault|bad/i);
});

test("team totals add people up and count who is over and who has no blocks", () => {
  const T = teamTotals([person("A", { byFamily: fam({ FUTURO: 120, NONE: 30 }), over: 0, free: 60 }), person("B", { byFamily: fam({ CUMPLIR: 200 }), over: 40 }), person("C")]);
  assert.equal(T.people, 3);
  assert.equal(T.scheduled, 350);
  assert.equal(T.available, 5760);
  assert.equal(T.overPeople, 1);
  assert.equal(T.unplannedPeople, 1);
  assert.deepEqual(T.byFamily, fam({ FUTURO: 120, CUMPLIR: 200, NONE: 30 }));
  assert.equal(shareOf({ byFamily: T.byFamily, scheduled: T.scheduled }, "CUMPLIR"), 57);
});

const e = (minutes: number, activity: string | null, userId: string, taskId: string, role = "NEGOCIADOR_OPERATIVO", family: Family | null = null): TimeEntry => ({ minutes, activity, family, userId, role, taskId });

test("activities: real minutes by activity with people and blocks; no activity is its own row, last (§31)", () => {
  const rows = activityRows([e(120, "remision", "u1", "t1"), e(90, "remision", "u2", "t2"), e(30, "remision", "u1", "t1"), e(300, "visitas", "u3", "t3", "NEGOCIADOR_COMERCIAL"), e(45, null, "u1", "t4"), e(0, "migo", "u1", "t5")]);
  assert.deepEqual(rows.map((r) => [r.key, r.minutes, r.people, r.blocks, r.candidate]), [["visitas", 300, 1, 1, false], ["remision", 240, 2, 2, true], [null, 45, 1, 1, false]]);
  assert.equal(rows[1].family, "CUMPLIR");
  assert.deepEqual(rows[1].byRole, { NEGOCIADOR_OPERATIVO: 240 });
});

test("automation: only paperwork and follow-up candidates from 1 h, most hours first, the document's sentence (§31)", () => {
  const rows = activityRows([e(5760, "remision", "u1", "t1"), e(2460, "migo", "u2", "t2"), e(2220, "conciliaciones", "u3", "t3"), e(50, "facturacion", "u1", "t4"), e(9000, "visitas", "u1", "t5"), e(600, "seguimiento-pago", "u1", "t6")]);
  const out = automationInsights(rows, { es: "este mes", en: "this month" });
  assert.deepEqual(out.map((x) => x.key), ["remision", "migo", "conciliaciones"]);
  assert.match(out[0].fact.es, /^«.+» tomó 96 h este mes, entre 1 persona \(1 bloque\)\.$/);
  assert.match(out[1].fact.es, /tomó 41 h este mes/);
  assert.equal(out[0].ask.es, "¿Qué parte de esto podría hacer SOLU?");
  assert.equal(automationInsights(rows, { es: "en noviembre", en: "in November" }, 10).length, 4);
});

test("automation candidates are real activities, never relationship, decision or learning work", () => {
  const known = new Map(FAMILIES.flatMap((f) => ACTIVITIES[f].map((a) => [a.key, f] as const)));
  for (const k of AUTOMATION_CANDIDATES) assert.ok(known.has(k), `unknown activity ${k}`);
  for (const k of ["visitas", "llamadas", "prospeccion", "negociacion", "reuniones-virtuales", "capacitacion"]) assert.ok(!AUTOMATION_CANDIDATES.has(k), k);
  assert.ok(![...AUTOMATION_CANDIDATES].some((k) => known.get(k) === "FUTURO"));
});

test("organisation shares: real time when there is some, otherwise what was planned (§30)", () => {
  const r = orgShares(fam({ FUTURO: 300, CUMPLIR: 600, RECURSOS: 100, NONE: 500 }), fam({ FUTURO: 999 }));
  assert.equal(r.basis, "real");
  assert.equal(r.total, 1000);
  assert.deepEqual(r.share, { FUTURO: 30, CONVERTIR: 0, CUMPLIR: 60, CAJA: 0, RECURSOS: 10 });
  const p = orgShares(fam(), fam({ FUTURO: 100, CAJA: 300 }));
  assert.equal(p.basis, "planned");
  assert.equal(p.share.CAJA, 75);
  assert.equal(orgShares(fam(), fam()).total, 0);
});

test("where time is lost: plain facts with a question, nothing when nothing was lost (§30)", () => {
  const none = wasteLines({ real: 0, unplanned: 0, unneededBlocks: 0, unneededMinutes: 0, moves: 0, blocked: 0, waiting: 0, decision: 0, noActivity: 0 });
  assert.equal(none.length, 0);
  const w = wasteLines({ real: 1200, unplanned: 300, unneededBlocks: 1, unneededMinutes: 60, moves: 4, blocked: 1, waiting: 2, decision: 0, noActivity: 0 });
  assert.deepEqual(w.map((x) => x.key), ["unplanned", "unneeded", "moves", "stopped"]);
  assert.match(w[0].text.es, /^Trabajo no planeado: 5 h \(25 % del tiempo registrado\)\./);
  assert.match(w[1].text.es, /^1 bloque se cerró como «No fue necesario»: 1 h que estaban planeadas\.$/);
  assert.match(w[3].text.es, /^3 bloques quedaron detenidos por otros: 2 esperando a un tercero, 0 necesitando una decisión, 1 bloqueado\.$/);
  for (const x of w) assert.ok(x.ask.es.startsWith("¿") && x.ask.en.endsWith("?"));
});

console.log(`${passed} team tests passed${process.exitCode ? " (with failures)" : ""}`);
