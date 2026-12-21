// Mi día: the rules without database (src/lib/day-rules.ts). Run: npm run test:day
import assert from "node:assert/strict";
import {
  MATTERS_MAX, RESULT, RESULTS, companyDayOf, elapsedMinutes, forToday, isResult, offeredNext, oneperDeal, parseWorked, pickMatters, plannedVsReal, resultName, timerReading, timerText, type MatterPick,
} from "../src/lib/day-rules";
import { dayView, mattersOf } from "../src/lib/day";
import type { Week, WeekBlock } from "../src/lib/week";
import type { Need } from "../src/lib/midia";

let passed = 0;
const test = (name: string, f: () => void) => { try { f(); passed++; } catch (e) { console.error(`FAIL ${name}\n  ${(e as Error).message}`); process.exitCode = 1; } };
const at = (s: string) => new Date(`2026-12-21T${s}:00.000Z`);
const M = (key: string, family: MatterPick["family"], level: MatterPick["level"], inDays: number | null = null, dealId: string | null = null): MatterPick => ({ key, family, level, in: inDays, dealId });

test("the seven results of the document, in its order and with its words", () => {
  assert.deepEqual(RESULTS.map((r) => RESULT[r].name.es.toLowerCase()), ["terminado", "avanzó", "esperando tercero", "necesita decisión", "bloqueado", "reprogramado", "no fue necesario"]);
  assert.equal(resultName("WAITING", true), "Esperando tercero");
  assert.equal(resultName("WAITING", false), "Waiting on someone");
  assert.equal(resultName("nope", true), "");
  assert.ok(isResult("DONE") && !isResult("done") && !isResult(null));
});

test("every result closes the block except «Reprogramado», which moves it and leaves it open", () => {
  assert.deepEqual(RESULTS.filter((r) => !RESULT[r].closes), ["MOVED"]);
});

test("a result never requires typing: where a next move is asked, SOLU offers one already written", () => {
  assert.deepEqual(RESULTS.filter((r) => RESULT[r].next), ["ADVANCED", "WAITING", "DECISION", "BLOCKED"]);
  assert.equal(offeredNext("ADVANCED", "Propuesta Bimbo", true), "Continuar: Propuesta Bimbo");
  assert.equal(offeredNext("WAITING", "Propuesta Bimbo", true), "Respuesta sobre: Propuesta Bimbo");
  assert.equal(offeredNext("BLOCKED", "Bimbo proposal", false), "Unblock: Bimbo proposal");
  assert.equal(offeredNext("DONE", "Propuesta Bimbo", true), "");
  assert.equal(offeredNext("UNNEEDED", "Propuesta Bimbo", true), "");
  assert.ok(offeredNext("ADVANCED", "x".repeat(400), true).length <= 200);
  for (const r of RESULTS) if (RESULT[r].next) { assert.ok(RESULT[r].ask.es && RESULT[r].ask.en); }
});

test("«Trabajé 1 h 15 min», written the way people write it", () => {
  const cases: [string, number | null][] = [
    ["75", 75], ["75 min", 75], ["75min", 75], ["90 minutos", 90], ["1:15", 75], ["0:45", 45], ["1h15", 75], ["1 h 15", 75], ["1 h 15 min", 75], ["1 hora y 15 minutos", 75],
    ["1,5 h", 90], ["1.5h", 90], ["2 horas", 120], ["2 h", 120], ["1 hour", 60], ["hora y media", 90], ["una hora y media", 90], ["1 hora y media", 90], ["media hora", 30], ["una hora", 60],
    ["  1 H 05  ", 65], ["15m", 15],
    ["", null], ["mucho", null], ["0", null], ["1:75", null], ["1 h 75", null], ["2000", null], ["-30", null], ["30 dias", null],
  ];
  for (const [text, want] of cases) assert.equal(parseWorked(text), want, `"${text}"`);
  assert.equal(parseWorked(null), null);
  assert.equal(parseWorked(undefined), null);
});

test("a timer counts whole minutes, and one left open is not counted", () => {
  assert.equal(elapsedMinutes(at("14:00"), at("15:25")), 85);
  assert.equal(elapsedMinutes(at("15:00"), at("14:00")), 0);
  assert.deepEqual(timerReading(at("14:00"), at("15:25"), true), { minutes: 85, trusted: true });
  assert.equal(timerReading(at("08:00"), at("16:00"), true).trusted, true);
  assert.equal(timerReading(at("08:00"), at("16:01"), true).trusted, false); // more than eight hours
  assert.equal(timerReading(at("14:00"), at("15:00"), false).trusted, false); // since another day
  // 23:30 in Bogotá is 04:30 UTC of the next date: still the same company day as 08:00 Bogotá (13:00 UTC).
  assert.equal(companyDayOf(Date.parse("2026-12-22T04:30:00Z")), companyDayOf(Date.parse("2026-12-21T13:00:00Z")));
  assert.notEqual(companyDayOf(Date.parse("2026-12-22T05:30:00Z")), companyDayOf(Date.parse("2026-12-21T13:00:00Z")));
});

test("the running clock reads like a clock", () => {
  assert.equal(timerText(0), "00:00");
  assert.equal(timerText(754), "12:34");
  assert.equal(timerText(3754), "1:02:34");
  assert.equal(timerText(-5), "00:00");
});

test("planned and real are told side by side, and no real time is never turned into a guess", () => {
  assert.equal(plannedVsReal(60, 85, true), "Planeado: 1 h · Real: 1 h 25");
  assert.equal(plannedVsReal(60, 0, true), "Planeado: 1 h · Real: sin registrar");
  assert.equal(plannedVsReal(45, 30, false), "Planned: 45 min · Actual: 30 min");
});

test("the day shows seven matters at most, each family first taking its places", () => {
  const items = [
    ...[1, 2, 3, 4].map((n) => M(`f${n}`, "FUTURO", 2, null)),
    ...[1, 2, 3, 4].map((n) => M(`c${n}`, "CONVERTIR", 1, n)),
    ...[1, 2, 3].map((n) => M(`u${n}`, "CUMPLIR", 1, n)),
    ...[1, 2, 3].map((n) => M(`k${n}`, "CAJA", 0, -n)),
    M("r1", "RECURSOS", 2, 0),
  ];
  const { top, rest } = pickMatters(items);
  assert.equal(top.length, MATTERS_MAX);
  const count = (f: string) => top.filter((x) => x.family === f).length;
  // 2 future, 2 to convert, 1 to deliver, 1 of cash, and the seventh place for the most serious left: cash at risk.
  assert.deepEqual([count("FUTURO"), count("CONVERTIR"), count("CUMPLIR"), count("CAJA"), count("RECURSOS")], [2, 2, 1, 2, 0]);
  assert.deepEqual(top.map((x) => x.family), ["FUTURO", "FUTURO", "CONVERTIR", "CONVERTIR", "CUMPLIR", "CAJA", "CAJA"]);
  assert.deepEqual(top.filter((x) => x.family === "CAJA").map((x) => x.key), ["k3", "k2"]); // the longest overdue first
  assert.equal(rest.length, items.length - 7);
  assert.equal(rest[0].key, "k1"); // what waits behind «Ver más» comes in order of seriousness
});

test("a family with nothing leaves its places to the most serious of the rest", () => {
  const items = [M("c1", "CONVERTIR", 1, 0), M("c2", "CONVERTIR", 1, 1), M("c3", "CONVERTIR", 0, 2), M("c4", "CONVERTIR", 2, null), M("r1", "RECURSOS", 1, 0)];
  const { top, rest } = pickMatters(items);
  assert.deepEqual(top.map((x) => x.key), ["c3", "c1", "c2", "c4", "r1"]);
  assert.equal(rest.length, 0);
  assert.deepEqual(pickMatters([]).top, []);
});

test("one suggestion per Need: of two about the same Need, the more serious stays", () => {
  const out = oneperDeal([M("a", "CONVERTIR", 1, 0, "d1"), M("b", "CUMPLIR", 0, 3, "d1"), M("c", "CAJA", 2, null, "d2"), M("d", "FUTURO", 2, null), M("e", "FUTURO", 2, null)]);
  assert.deepEqual(out.map((x) => x.key), ["b", "c", "d", "e"]);
});

test("between two equally serious matters, the situation SOLU already follows goes before a suggestion", () => {
  const { top } = pickMatters([{ ...M("pan:x", "CONVERTIR", 1, 0), tie: 1 }, { ...M("w-1", "CONVERTIR", 1, 0), tie: 0 }, { ...M("a-sug", "CONVERTIR", 1, 0), tie: 1 }]);
  assert.deepEqual(top.map((x) => x.key), ["w-1", "a-sug", "pan:x"]);
});

test("what SOLU suggests for the week is a matter for today only when today needs it", () => {
  assert.equal(forToday({ family: "CUMPLIR", tone: "risk", in: 5 }), true);
  assert.equal(forToday({ family: "CAJA", tone: "attn", in: null }), true);
  assert.equal(forToday({ family: "CUMPLIR", tone: "info", in: 0 }), true);
  assert.equal(forToday({ family: "CUMPLIR", tone: "info", in: -2 }), true);
  assert.equal(forToday({ family: "CUMPLIR", tone: "info", in: 3 }), false);
  assert.equal(forToday({ family: "RECURSOS", tone: "info", in: null }), false);
  assert.equal(forToday({ family: "FUTURO", tone: "info", in: null }), true); // future to build has no deadline of its own
});

// ---------- Today inside the week (src/lib/day.ts) ----------
const blk = (id: string, day: string, start: number | null, more: Partial<WeekBlock> = {}): WeekBlock => ({
  id, title: id, day, start, minutes: 60, family: "CONVERTIR", guessed: false, activity: null, purpose: null, done: false, account: null, dealId: null, dealCode: null, refLabel: null, href: null,
  seriesId: null, inOutlook: false, due: null, from: null, real: 0, timerAt: null, result: null, accountHref: null, log: [], ...more,
});
const wd = (day: string, today: boolean, past: boolean, more = {}) => ({ day, today, past, off: null, trip: null, workday: 570, fixed: 0, available: 570, scheduled: 0, real: 0, ...more });
const week = (over: Partial<Week> = {}): Week => ({
  start: "2026-12-21", end: "2026-12-27", isCurrent: true, showWeekend: false, fromMin: 420, toMin: 1080, nowMin: 780,
  days: [wd("2026-12-21", false, true), wd("2026-12-22", false, true), wd("2026-12-23", true, false, { scheduled: 150, real: 40, available: 540 }), wd("2026-12-24", false, false), wd("2026-12-25", false, false, { off: "holiday", workday: 0, available: 0 }), wd("2026-12-26", false, false, { off: "weekend", workday: 0, available: 0 }), wd("2026-12-27", false, false, { off: "weekend", workday: 0, available: 0 })],
  blocks: [], fixed: [], load: { workday: 0, fixed: 0, available: 0, scheduled: 0, reserve: 0, free: 0, reserveUsed: 0, over: 0 }, bufferPct: 20,
  byFamily: { FUTURO: 0, CONVERTIR: 0, CUMPLIR: 0, CAJA: 0, RECURSOS: 0, NONE: 0 }, suggestions: [], kept: [], top5: [], series: [], people: [], outlook: { connected: false, error: null }, running: null, ...over,
});

test("«Tu día»: today's blocks by hour and then the ones with no hour; earlier open blocks of the week; tomorrow", () => {
  const w = week({
    blocks: [blk("late-done", "2026-12-21", 600, { done: true }), blk("late-open", "2026-12-22", 540), blk("late-mon", "2026-12-21", null), blk("b-14", "2026-12-23", 840), blk("b-none", "2026-12-23", null), blk("b-08", "2026-12-23", 480), blk("tom", "2026-12-24", 600), blk("tom-done", "2026-12-24", 660, { done: true })],
    fixed: [{ key: "o-1", day: "2026-12-23", start: 660, minutes: 30, title: "Meet", kind: "outlook", href: null }, { key: "o-2", day: "2026-12-24", start: 540, minutes: 60, title: "Meet 2", kind: "outlook", href: null }],
  });
  const d = dayView(w)!;
  assert.equal(d.date, "2026-12-23");
  assert.deepEqual(d.blocks.map((b) => b.id), ["b-08", "b-14", "b-none"]);
  assert.deepEqual(d.fixed.map((f) => f.key), ["o-1"]);
  assert.deepEqual(d.late.map((b) => b.id), ["late-mon", "late-open"]); // the closed one does not come back; Monday first
  assert.deepEqual(d.tomorrow!.blocks.map((b) => b.id), ["tom"]);
  assert.deepEqual(d.tomorrow!.fixed.map((f) => f.key), ["o-2"]);
  assert.deepEqual([d.available, d.planned, d.real, d.open, d.closed], [540, 150, 40, 3, 0]);
  assert.equal(dayView(week({ isCurrent: false, days: week().days.map((x) => ({ ...x, today: false })) })), null);
  const sunday = week({ days: week().days.map((x) => ({ ...x, today: x.day === "2026-12-27" })) });
  assert.equal(dayView(sunday)!.tomorrow, null); // the next day belongs to another week
});

const need = (key: string, family: Need["family"], tone: Need["tone"], dealId: string | null, atDays: number): Need => ({
  key, family, dealId, tone, rank: 0, at: Date.parse("2026-12-23T00:00:00Z") + atDays * 864e5, due: { main: "" }, who: { title: key, sub: "" }, why: { text: "" }, changed: { text: "" }, impact: { text: "" }, next: "", primary: { label: "", href: "" }, context: "",
});
const sug = (key: string, family: Need["family"], tone: "risk" | "attn" | "info", inDays: number | null, dealId: string | null = null) =>
  ({ key, family, tone, title: key, detail: "", who: "", code: "", href: "/", in: inDays, minutes: 30, activity: null, dealId }) as Week["suggestions"][number];

test("«Tus asuntos de hoy»: situations and suggestions together, one per Need, only what today needs", () => {
  const now = new Date("2026-12-23T00:00:00Z");
  const { top, rest } = mattersOf(
    [need("p-inv1", "CAJA", "risk", "d9", -3), need("m-d1", "CONVERTIR", "move", "d1", 0), need("n-d2", "CONVERTIR", "clarity", "d2", 1)],
    [
      sug("pan:quotes:q1:valid", "CONVERTIR", "attn", -1, "d1"), // the same Need as m-d1: stays out
      sug("pan:cash:inv1", "CAJA", "attn", -10), // the same invoice as p-inv1: stays out
      sug("pan:orders:d5:prom", "CUMPLIR", "risk", 2, "d5"),
      sug("pan:orders:d5:eta", "CUMPLIR", "attn", 1, "d5"), // a second line of the same Need: the more serious stays
      sug("pan:orders:d6:eta", "CUMPLIR", "info", 5, "d6"), // not for today
      sug("quiet:a1", "FUTURO", "attn", null), sug("quiet:a2", "FUTURO", "info", null), sug("visit:v1", "FUTURO", "info", 3),
      sug("task:t1", "RECURSOS", "info", 0),
    ],
    now,
  );
  const keys = [...top, ...rest].map((x) => x.key);
  assert.ok(!keys.includes("pan:quotes:q1:valid") && !keys.includes("pan:cash:inv1") && !keys.includes("pan:orders:d5:eta") && !keys.includes("pan:orders:d6:eta"), keys.join(" "));
  assert.equal(top.length, 7);
  // 2 future (the one that needs care, then the nearest date), 2 to convert, 1 to deliver, 1 of cash; the seventh place
  // goes to the most serious of the rest: a to-do dated today before a customer with no date.
  assert.deepEqual(top.map((x) => x.key), ["quiet:a1", "visit:v1", "m-d1", "n-d2", "pan:orders:d5:prom", "p-inv1", "task:t1"]);
  assert.deepEqual(rest.map((x) => x.key), ["quiet:a2"]);
  assert.ok(top.every((x) => (x.kind === "need") === !x.key.includes(":")));
});

console.log(process.exitCode ? "Some checks failed" : `day-rules: ${passed} checks passed`);
