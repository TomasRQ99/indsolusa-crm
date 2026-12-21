// Mi semana: the rules without database (src/lib/week-rules.ts). Run: npm run test:week
import assert from "node:assert/strict";
import {
  ACTIVITIES, FAMILIES, FAMILY, activityOf, busyInside, bySuggest, clampBuffer, clampMinutes, clock, dayCapacity, familyOf, familyOfPanorama, firstGap, hiddenByMark, hm, layoutDay,
  minutesOf, nameOfPanorama, overloadText, parseWeek, seriesDays, weekdaysText, weekLoad, weekStartOf, type Suggestion,
} from "../src/lib/week-rules";

let passed = 0;
const test = (name: string, f: () => void) => { try { f(); passed++; } catch (e) { console.error(`FAIL ${name}\n  ${(e as Error).message}`); process.exitCode = 1; } };
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const H = 60;

test("five families, each with its question of the week, and every activity of the document in exactly one", () => {
  assert.deepEqual([...FAMILIES], ["FUTURO", "CONVERTIR", "CUMPLIR", "CAJA", "RECURSOS"]);
  for (const f of FAMILIES) { assert.ok(FAMILY[f].ask.es.startsWith("¿") && FAMILY[f].ask.es.endsWith("?")); assert.ok(FAMILY[f].ask.en.endsWith("?")); }
  assert.equal(FAMILY.FUTURO.ask.es, "¿Qué futuro necesito construir esta semana?");
  assert.deepEqual(FAMILIES.map((f) => ACTIVITIES[f].length), [17, 18, 20, 10, 11]);
  const keys = FAMILIES.flatMap((f) => ACTIVITIES[f].map((a) => a.key));
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(activityOf("migo")?.family, "CUMPLIR");
  assert.equal(activityOf("cobro")?.family, "CAJA");
  assert.equal(activityOf("no-existe"), null);
});

test("the family of a block: what the person chose wins; otherwise what it is tied to; otherwise nothing is invented", () => {
  assert.equal(familyOf({ family: "CAJA", deal: { stage: "LEAD" } }), "CAJA");
  assert.equal(familyOf({ activity: "localizacion" }), "CONVERTIR");
  assert.equal(familyOf({ deal: { stage: "PROPOSAL", poAcceptedAt: null } }), "CONVERTIR");
  assert.equal(familyOf({ deal: { stage: "WON" } }), "CUMPLIR");
  assert.equal(familyOf({ deal: { stage: "NEGOTIATION", poAcceptedAt: day("2026-12-01") } }), "CUMPLIR");
  assert.equal(familyOf({ hasProject: true, hasAccount: true }), "RECURSOS");
  assert.equal(familyOf({ hasAccount: true }), "FUTURO");
  assert.equal(familyOf({ hasExploration: true }), "FUTURO");
  assert.equal(familyOf({ family: "OTRA" }), null);
  assert.equal(familyOf({}), null);
});

test("the week starts on Monday, whatever day the link names", () => {
  assert.equal(weekStartOf(day("2026-12-21")).toISOString().slice(0, 10), "2026-12-21"); // a Monday
  assert.equal(weekStartOf(day("2026-12-27")).toISOString().slice(0, 10), "2026-12-21"); // its Sunday
  assert.equal(weekStartOf(day("2026-12-28")).toISOString().slice(0, 10), "2026-12-28");
  assert.equal(parseWeek("2026-12-30", day("2026-12-21")).toISOString().slice(0, 10), "2026-12-28");
  assert.equal(parseWeek("lo-que-sea", day("2026-12-23")).toISOString().slice(0, 10), "2026-12-21");
  assert.equal(parseWeek(undefined, day("2026-12-23")).toISOString().slice(0, 10), "2026-12-21");
});

test("hours read the way the screen writes them", () => {
  assert.equal(hm(32 * H), "32 h");
  assert.equal(hm(90), "1 h 30");
  assert.equal(hm(45), "45 min");
  assert.equal(hm(0), "0 min");
  assert.equal(clock(870), "14:30");
  assert.equal(minutesOf("14:30"), 870);
  assert.equal(minutesOf("8:00"), 480);
  assert.equal(minutesOf(""), null);
  assert.equal(minutesOf("25:00"), null);
  assert.equal(clampMinutes(7), 15);
  assert.equal(clampMinutes(52), 45);
  assert.equal(clampMinutes(9000), 480);
  assert.equal(clampBuffer(20), 20);
  assert.equal(clampBuffer(90), 50);
  assert.equal(clampBuffer(-5), 0);
  assert.equal(clampBuffer(Number.NaN), 20);
});

test("meetings take capacity only inside the working day, and two at the same hour count once", () => {
  const from = 8 * H, to = 17 * H + 30;
  assert.equal(busyInside([{ start: 9 * H, minutes: 60 }], from, to), 60);
  assert.equal(busyInside([{ start: 9 * H, minutes: 60 }, { start: 9 * H + 30, minutes: 60 }], from, to), 90); // overlap counted once
  assert.equal(busyInside([{ start: 7 * H, minutes: 90 }], from, to), 30); // only the part after 08:00
  assert.equal(busyInside([{ start: 17 * H, minutes: 120 }], from, to), 30); // only the part before 17:30
  assert.equal(busyInside([{ start: 19 * H, minutes: 60 }], from, to), 0); // a dinner takes nothing
  assert.deepEqual(dayCapacity(570, [{ start: 10 * H, minutes: 90 }]), { fixed: 90, available: 480 });
  assert.deepEqual(dayCapacity(0, [{ start: 10 * H, minutes: 90 }]), { fixed: 0, available: 0 }); // a holiday has nothing to take from
});

test("«Capacidad disponible · Programado · Reserva · Libre», as in the document's example", () => {
  // 32 h available, 25 h scheduled, the reserve at 15.625 % gives 5 h → 2 h free
  const d = (available: number, scheduled: number) => ({ workday: available, fixed: 0, available, scheduled });
  const l = weekLoad([d(8 * H, 5 * H), d(8 * H, 5 * H), d(8 * H, 5 * H), d(8 * H, 5 * H), d(0, 0), d(0, 5 * H)], 20);
  assert.equal(l.available, 32 * H);
  assert.equal(l.scheduled, 25 * H);
  assert.equal(l.reserve, Math.round(32 * H * 0.2)); // 6 h 24
  assert.equal(l.free, 32 * H - l.reserve - 25 * H);
  assert.equal(l.reserveUsed, 0);
  assert.equal(l.over, 0);
});

test("a week past its free time uses the reserve first, and only past the capacity is it overloaded", () => {
  const one = (scheduled: number) => weekLoad([{ workday: 40 * H, fixed: 8 * H, available: 32 * H, scheduled }], 20);
  const reserve = Math.round(32 * H * 0.2);
  const inReserve = one(30 * H);
  assert.equal(inReserve.free, 0);
  assert.equal(inReserve.reserveUsed, 30 * H - (32 * H - reserve));
  assert.equal(inReserve.over, 0);
  const over = one(37 * H);
  assert.equal(over.reserveUsed, reserve);
  assert.equal(over.over, 5 * H);
  assert.equal(overloadText(over, true), "Has comprometido 37 h sobre 32 h disponibles."); // the document's own sentence
  assert.equal(overloadText(over, false), "You have committed 37 h against 32 h available.");
  assert.equal(weekLoad([{ workday: 40 * H, fixed: 0, available: 40 * H, scheduled: 0 }], 0).reserve, 0);
});

test("«Agendar» puts a block in the first gap where it fits, never on top of something", () => {
  const from = 8 * H, to = 17 * H + 30;
  assert.equal(firstGap([], from, to, 30), 8 * H);
  assert.equal(firstGap([{ start: 8 * H, minutes: 60 }], from, to, 30), 9 * H);
  assert.equal(firstGap([{ start: 8 * H, minutes: 60 }, { start: 9 * H + 15, minutes: 45 }], from, to, 30), 10 * H); // 15 min between them is not enough
  assert.equal(firstGap([{ start: 8 * H, minutes: 60 }, { start: 9 * H + 30, minutes: 30 }], from, to, 30), 9 * H);
  assert.equal(firstGap([], from, to, 30, 10 * H + 7), 10 * H + 15); // today: from now on, on the quarter hour
  assert.equal(firstGap([{ start: 8 * H, minutes: 570 }], from, to, 30), null); // a full day
  assert.equal(firstGap([], from, to, 30, 17 * H + 15), null); // too late today
  assert.equal(firstGap([{ start: 7 * H, minutes: 120 }], from, to, 60), 9 * H); // a meeting that started before 08:00
});

test("blocks that share an hour sit side by side", () => {
  const out = layoutDay([{ id: "a", start: 9 * H, minutes: 60 }, { id: "b", start: 9 * H + 30, minutes: 60 }, { id: "c", start: 11 * H, minutes: 30 }]);
  const by = Object.fromEntries(out.map((x) => [x.id, x]));
  assert.deepEqual([by.a.col, by.a.cols], [0, 2]);
  assert.deepEqual([by.b.col, by.b.cols], [1, 2]);
  assert.deepEqual([by.c.col, by.c.cols], [0, 1]); // alone again: full width
  const three = layoutDay([{ start: 9 * H, minutes: 120 }, { start: 9 * H, minutes: 30 }, { start: 9 * H + 30, minutes: 30 }]);
  assert.deepEqual(three.map((x) => [x.col, x.cols]), [[0, 2], [1, 2], [1, 2]]); // the third reuses the column the second left free
});

test("a weekly series: only its days, never in the past, never on a holiday, never while paused, never a day taken out", () => {
  const monday = day("2026-12-21");
  const s = { weekdays: [1, 4], startsOn: day("2026-12-01"), pausedAt: null, endedAt: null, skipped: [] as Date[] };
  const iso = (l: Date[]) => l.map((d) => d.toISOString().slice(0, 10));
  assert.deepEqual(iso(seriesDays(s, monday, day("2026-12-21"))), ["2026-12-21", "2026-12-24"]);
  assert.deepEqual(iso(seriesDays(s, monday, day("2026-12-22"))), ["2026-12-24"]); // Monday already passed
  assert.deepEqual(iso(seriesDays({ ...s, weekdays: [1, 5] }, monday, monday)), ["2026-12-21"]); // Friday 25 Dec is a holiday
  assert.deepEqual(iso(seriesDays({ ...s, skipped: [day("2026-12-24")] }, monday, monday)), ["2026-12-21"]);
  assert.deepEqual(seriesDays({ ...s, pausedAt: new Date() }, monday, monday), []);
  assert.deepEqual(seriesDays({ ...s, endedAt: new Date() }, monday, monday), []);
  assert.deepEqual(seriesDays({ ...s, startsOn: day("2026-12-28") }, monday, monday), []); // it starts next week
  assert.deepEqual(iso(seriesDays({ ...s, weekdays: [6] }, monday, monday)), ["2026-12-26"]); // Saturday only when chosen
  assert.equal(weekdaysText([4, 2], true), "martes y jueves");
  assert.equal(weekdaysText([1], true), "lunes");
  assert.equal(weekdaysText([1, 3, 5], false), "Monday, Wednesday and Friday");
});

test("a line of Mi panorama becomes a suggestion of the right family, with a short name", () => {
  assert.equal(familyOfPanorama("needs", "d1:need"), "CONVERTIR");
  assert.equal(familyOfPanorama("quotes", "q1:decide"), "CONVERTIR");
  assert.equal(familyOfPanorama("orders", "p1:po"), "CONVERTIR"); // an order still to accept is business to close
  assert.equal(familyOfPanorama("orders", "d1:nopo"), "CONVERTIR");
  assert.equal(familyOfPanorama("orders", "x1:eta"), "CUMPLIR");
  assert.equal(familyOfPanorama("cash", "inv1"), "CAJA");
  assert.equal(familyOfPanorama("credit", "a1:near"), "CAJA");
  assert.equal(familyOfPanorama("projects", "p1:quiet"), "RECURSOS");
  assert.equal(familyOfPanorama("tasks", "t1"), null); // to-dos are offered as themselves
  assert.deepEqual(nameOfPanorama("quotes", "q1:decide", "Bimbo", true), { title: "Decisión del cliente · Bimbo", activity: "decision" });
  assert.deepEqual(nameOfPanorama("orders", "p1:po", "Colanta", true), { title: "Revisar la orden de compra · Colanta", activity: "revision-oc" });
  assert.deepEqual(nameOfPanorama("cash", "inv1", "PepsiCo", false), { title: "Invoice collection · PepsiCo", activity: "cobro" });
  assert.equal(nameOfPanorama("orders", "x1:rara", "", true).title, "Cumplir el pedido");
});

test("what is at risk comes first, then what needs care, then the nearest date", () => {
  const s = (key: string, tone: Suggestion["tone"], n: number | null): Suggestion => ({ key, family: "CONVERTIR", tone, title: key, detail: "", who: "", code: "", href: "/", in: n, minutes: 30, activity: null });
  const order = [s("a", "info", 1), s("b", "attn", 3), s("c", "risk", 5), s("d", "attn", -2), s("e", "info", null)].sort(bySuggest).map((x) => x.key);
  assert.deepEqual(order, ["c", "d", "b", "a", "e"]);
});

test("«Posponer» hides until its day; «No requiere acción» until the matter gets worse; «Delegar» while the other block is open", () => {
  const today = day("2026-12-21");
  assert.equal(hiddenByMark(undefined, "risk", today, false), false);
  assert.equal(hiddenByMark({ state: "SNOOZED", until: day("2026-12-23"), tone: "attn" }, "attn", today, false), true);
  assert.equal(hiddenByMark({ state: "SNOOZED", until: day("2026-12-21"), tone: "attn" }, "attn", today, false), false); // its day arrived
  assert.equal(hiddenByMark({ state: "DISMISSED", until: null, tone: "info" }, "info", today, false), true);
  assert.equal(hiddenByMark({ state: "DISMISSED", until: null, tone: "info" }, "attn", today, false), false); // it got more serious
  assert.equal(hiddenByMark({ state: "DISMISSED", until: null, tone: "attn" }, "risk", today, false), false);
  assert.equal(hiddenByMark({ state: "DISMISSED", until: null, tone: "risk" }, "attn", today, false), true); // it only got lighter
  assert.equal(hiddenByMark({ state: "DELEGATED", until: null, tone: "attn" }, "attn", today, true), true);
  assert.equal(hiddenByMark({ state: "DELEGATED", until: null, tone: "attn" }, "attn", today, false), false); // their to-do closed and the matter is still here
});

console.log(`${passed} checks of Mi semana passed`);
