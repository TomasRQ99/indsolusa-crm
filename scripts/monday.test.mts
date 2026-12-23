// «Lunes de prospección»: the day of the session, which commitment was in force in a week, where the session stands,
// how the progress of an objective is counted and what SOLU suggests (src/lib/monday-rules.ts).
// Run: npm run test:monday
import assert from "node:assert/strict";
import { isHoliday } from "../src/lib/holidays";
import {
  answeredAt, blockUntouched, bogotaDay, clampTarget, commitmentFor, commitState, commitText, GOAL, GOAL_KINDS, GOAL_OF_LIST, goalProgress, LIST, listOf, MONDAY, NO_FACTS, progressText,
  removedThisWeek, sessionDay, sessionHeld, sessionState, suggestGoals, supplierQuiet, wasQuiet, WHO_SEES, type CommitRow, type GoalFacts, type SessionBlock,
  canCarry, carriedGoal, carryWeek, frozenProgress, lastWorkDay, proposeResult, RESULT, RESULTS, reviewTally, reviewTime, tallyText, weekEnding, WHO_SEES_REVIEW,
  historyWeeks, LEADER_SEES, OWN_ROW, seenBy, TEAM_PURPOSE, teamClosed, teamCommitted, teamCounts, teamGoals, teamReal, teamSession, UNCONFIRMED, weekSession, weekTime, type TeamCell,
} from "../src/lib/monday-rules";
import { hm } from "../src/lib/week-rules";

let passed = 0;
const test = (name: string, f: () => void) => { try { f(); passed++; } catch (e) { console.error(`FAIL ${name}\n  ${(e as Error).message}`); process.exitCode = 1; } };

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
/** An instant given in Bogotá time ("2027-01-13 10:30"). */
const at = (s: string) => new Date(`${s.replace(" ", "T")}:00.000-05:00`);
const iso = (x: Date | null) => (x ? x.toISOString().slice(0, 10) : null);
const row = (id: string, startsOn: string, o: Partial<CommitRow> = {}): CommitRow => ({ id, startMin: 480, minutes: 60, startsOn: d(startsOn), pausedAt: null, endedAt: null, createdAt: at(`${startsOn} 07:00`), skipped: [], ...o });
const block = (o: Partial<SessionBlock> = {}): SessionBlock => ({ id: "b", day: d("2027-01-04"), start: 480, minutes: 60, done: false, result: null, real: 0, running: false, ...o });
const facts = (o: Partial<GoalFacts> = {}): GoalFacts => ({ ...NO_FACTS, ...o });

// ---------- The day of the session ----------

test("the session is on Monday; a holiday Monday moves it to the next working day of the same week", () => {
  assert.equal(iso(sessionDay(d("2027-01-04"))), "2027-01-04");
  assert.ok(isHoliday(d("2027-01-11")), "Monday 11 Jan 2027 is a holiday in Colombia (Reyes)");
  assert.equal(iso(sessionDay(d("2027-01-11"))), "2027-01-12");
});

test("an approved absence on Monday moves it too; a week with no working day has no session", () => {
  const away = (...days: string[]) => (x: Date) => days.includes(iso(x)!);
  assert.equal(iso(sessionDay(d("2027-01-04"), away("2027-01-04"))), "2027-01-05");
  assert.equal(iso(sessionDay(d("2027-01-04"), away("2027-01-04", "2027-01-05", "2027-01-06"))), "2027-01-07");
  // holiday Monday and away on Tuesday: Wednesday
  assert.equal(iso(sessionDay(d("2027-01-11"), away("2027-01-12"))), "2027-01-13");
  assert.equal(sessionDay(d("2027-01-04"), () => true), null);
  // it never leaves its week: Saturday and Sunday are not offered
  assert.equal(sessionDay(d("2027-01-04"), away("2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08")), null);
});

test("the company day is Bogotá's, not UTC", () => {
  assert.equal(iso(bogotaDay(new Date("2027-01-12T03:00:00.000Z"))), "2027-01-11"); // 22:00 on the 11th in Bogotá
  assert.equal(iso(bogotaDay(new Date("2027-01-12T05:00:00.000Z"))), "2027-01-12");
});

// ---------- The commitment and its history ----------

test("no commitment: nothing is in force and nothing is ever assumed", () => {
  assert.equal(commitmentFor([], d("2027-01-04")), null);
  assert.deepEqual(commitState([], d("2027-01-04")), { state: "none", row: null });
});

test("a commitment counts from the week it starts, not before", () => {
  const rows = [row("a", "2027-01-11")];
  assert.equal(commitmentFor(rows, d("2027-01-04")), null);
  assert.equal(commitmentFor(rows, d("2027-01-11"))?.id, "a");
  assert.equal(commitmentFor(rows, d("2027-03-01"))?.id, "a");
});

test("a change in the middle of a week applies from that week and leaves the weeks before as they were", () => {
  // 60 min since 4 Jan; on Wednesday 20 Jan it becomes 90 min (the old row is stopped, a new one starts that week)
  const rows = [row("old", "2027-01-04", { endedAt: at("2027-01-20 10:30") }), row("new", "2027-01-18", { minutes: 90, createdAt: at("2027-01-20 10:30") })];
  assert.equal(commitmentFor(rows, d("2027-01-04"))?.minutes, 60);
  assert.equal(commitmentFor(rows, d("2027-01-11"))?.minutes, 60);
  assert.equal(commitmentFor(rows, d("2027-01-18"))?.minutes, 90);
  assert.equal(commitmentFor(rows, d("2027-01-25"))?.minutes, 90);
});

test("two changes in the same week: the last one is the one in force", () => {
  const rows = [row("a", "2027-01-18", { minutes: 30, createdAt: at("2027-01-18 08:00"), endedAt: at("2027-01-19 09:00") }), row("b", "2027-01-18", { minutes: 45, createdAt: at("2027-01-19 09:00") })];
  assert.equal(commitmentFor(rows, d("2027-01-18"))?.id, "b");
});

test("paused: out from the week of the pause, the weeks before keep it; resuming opens a new commitment", () => {
  const paused = [row("a", "2027-01-04", { pausedAt: at("2027-01-20 16:00") })];
  assert.equal(commitmentFor(paused, d("2027-01-11"))?.id, "a");
  assert.equal(commitmentFor(paused, d("2027-01-18")), null);
  assert.equal(commitState(paused, d("2027-01-25")).state, "paused");
  assert.equal(commitState(paused, d("2027-01-25")).row?.minutes, 60);
  // resumed on 8 Feb: the paused row is closed and a new one starts
  const resumed = [row("a", "2027-01-04", { pausedAt: at("2027-01-20 16:00"), endedAt: at("2027-02-08 08:10") }), row("b", "2027-02-08", { createdAt: at("2027-02-08 08:10") })];
  assert.equal(commitmentFor(resumed, d("2027-01-11"))?.id, "a");
  assert.equal(commitmentFor(resumed, d("2027-01-25")), null);
  assert.equal(commitState(resumed, d("2027-01-25")).state, "none");
  assert.equal(commitmentFor(resumed, d("2027-02-08"))?.id, "b");
});

test("a pause late on Sunday night in Bogotá still belongs to that week", () => {
  // Sunday 24 Jan 23:30 in Bogotá is already Monday 25 in UTC
  const rows = [row("a", "2027-01-04", { pausedAt: at("2027-01-24 23:30") })];
  assert.equal(commitmentFor(rows, d("2027-01-18")), null);
});

test("the block taken out by hand is remembered for that week only", () => {
  const r = row("a", "2027-01-04", { skipped: [d("2027-01-11")] });
  assert.equal(removedThisWeek(r, d("2027-01-11")), true);
  assert.equal(removedThisWeek(r, d("2027-01-18")), false);
  assert.equal(removedThisWeek(null, d("2027-01-11")), false);
});

// ---------- Where the session stands ----------

test("the states of the session through a week", () => {
  const w = d("2027-01-04"), base = { hasCommit: true, block: null as SessionBlock | null, day: d("2027-01-04"), removed: false, weekStart: w };
  assert.equal(sessionState({ ...base, hasCommit: false, today: d("2027-01-04") }), "none");
  assert.equal(sessionState({ ...base, day: d("2027-01-05"), today: d("2027-01-04") }), "upcoming");
  assert.equal(sessionState({ ...base, today: d("2027-01-04") }), "today");
  assert.equal(sessionState({ ...base, today: d("2027-01-06") }), "late"); // nobody opened SOLU on Monday: it can still be held
  assert.equal(sessionState({ ...base, removed: true, today: d("2027-01-06") }), "removed");
  assert.equal(sessionState({ ...base, day: null, today: d("2027-01-06") }), "off");
  assert.equal(sessionState({ ...base, today: d("2027-01-11") }), "past");
  assert.equal(sessionState({ ...base, block: block(), today: d("2027-01-04") }), "today");
  assert.equal(sessionState({ ...base, block: block({ day: d("2027-01-07") }), today: d("2027-01-05") }), "upcoming"); // the person moved it to Thursday
  assert.equal(sessionState({ ...base, block: block(), today: d("2027-01-08") }), "late");
  assert.equal(sessionState({ ...base, block: block({ done: true, result: "DONE" }), today: d("2027-01-20") }), "done");
  assert.equal(sessionState({ ...base, block: block(), today: d("2027-01-11") }), "past");
  // a block that exists is shown even when the commitment was paused afterwards
  assert.equal(sessionState({ ...base, hasCommit: false, block: block(), today: d("2027-01-04") }), "today");
});

test("held = real time, or closed with a result other than «No fue necesario»; opening the page is not holding it", () => {
  assert.equal(sessionHeld(null), false);
  assert.equal(sessionHeld(block()), false);
  assert.equal(sessionHeld(block({ real: 20 })), true);
  assert.equal(sessionHeld(block({ done: true, result: "DONE" })), true);
  assert.equal(sessionHeld(block({ done: true, result: "UNNEEDED" })), false);
  assert.equal(sessionHeld(block({ done: true, result: "UNNEEDED", real: 15 })), true);
});

test("a change of the commitment touches this week's block only while it has not been started", () => {
  assert.equal(blockUntouched(block()), true);
  assert.equal(blockUntouched(block({ real: 5 })), false);
  assert.equal(blockUntouched(block({ running: true })), false);
  assert.equal(blockUntouched(block({ done: true })), false);
  assert.equal(blockUntouched(null), false);
});

// ---------- The lists ----------

test("each list has its own key, so a line is never read as another list's", () => {
  assert.equal(listOf("prospect:abc"), "prospects");
  assert.equal(listOf("quiet:abc"), "quiet");
  assert.equal(listOf("supplier:abc"), "suppliers");
  assert.equal(listOf("mail:abc"), "mail");
  assert.equal(listOf("stalled:abc"), null);
  assert.equal(new Set(Object.values(LIST).map((l) => l.prefix)).size, 4);
});

test("a supplier is offered after 90 days with no purchase, and never when it was never bought from", () => {
  const now = at("2027-04-01 09:00");
  assert.equal(supplierQuiet(null, now), false);
  assert.equal(supplierQuiet(at("2027-01-05 09:00"), now), false); // 86 days
  assert.equal(supplierQuiet(at("2027-01-01 09:00"), now), true); // 90 days
  assert.equal(MONDAY.supplierQuietDays, 90);
});

test("a customer was inactive when 45 days or more had passed since the contact before (or since it was created)", () => {
  assert.equal(wasQuiet(at("2027-03-01 10:00"), at("2027-01-10 10:00"), at("2026-06-01 10:00")), true);
  assert.equal(wasQuiet(at("2027-03-01 10:00"), at("2027-02-10 10:00"), at("2026-06-01 10:00")), false);
  assert.equal(wasQuiet(at("2027-03-01 10:00"), null, at("2027-01-01 10:00")), true);
  assert.equal(wasQuiet(at("2027-03-01 10:00"), null, at("2027-02-20 10:00")), false);
});

test("a reply is answered by the first email that left SOLU after it, to that address or about that record", () => {
  const r = { id: "m1", toAddr: "Compras@Cliente.com", refKind: "QUOTE", refId: "q1", repliedAt: at("2027-01-05 10:00"), replyFrom: "jefe@cliente.com" };
  assert.equal(answeredAt(r, []), null);
  assert.equal(answeredAt(r, [{ toAddr: "compras@cliente.com", at: at("2027-01-04 09:00") }]), null); // sent before the reply
  assert.equal(answeredAt(r, [{ toAddr: "otro@otra.com", refKind: "QUOTE", refId: "q2", at: at("2027-01-06 09:00") }]), null);
  assert.equal(answeredAt(r, [{ toAddr: "compras@cliente.com", at: at("2027-01-06 09:00") }])?.getTime(), at("2027-01-06 09:00").getTime());
  assert.equal(answeredAt(r, [{ toAddr: "JEFE@cliente.com ", at: at("2027-01-07 09:00") }])?.getTime(), at("2027-01-07 09:00").getTime());
  assert.equal(answeredAt(r, [{ toAddr: "x@y.com", refKind: "QUOTE", refId: "q1", at: at("2027-01-08 09:00") }, { toAddr: "compras@cliente.com", at: at("2027-01-06 09:00") }])?.getTime(), at("2027-01-06 09:00").getTime());
});

// ---------- Objectives ----------

const goal = (kind: string, target: number, o: Partial<{ manual: number; refKind: string | null; refId: string | null }> = {}) => ({ kind, target, manual: 0, refKind: null, refId: null, ...o });

test("progress comes only from what is on record; with nothing on record it is zero", () => {
  for (const k of GOAL_KINDS) {
    const p = goalProgress(goal(k, 3), NO_FACTS);
    assert.equal(p.total, 0, k);
    assert.equal(p.recorded, 0, k);
  }
});

test("each type counts its own fact", () => {
  const f = facts({ contacted: ["a1", "a2", "a3"], quietContacted: ["a1", "a2"], prospectsDecided: ["p1"], suppliersTouched: ["s1", "s2"], suppliersResumed: ["s1"], repliesAnswered: ["m1", "m2"], needs: 4, proposals: 2, proposalDeals: ["d1", "d2"] });
  assert.equal(goalProgress(goal("QUIET_CUSTOMERS", 3), f).recorded, 2); // only the ones that were inactive
  assert.equal(goalProgress(goal("PROSPECTS", 5), f).recorded, 1);
  assert.equal(goalProgress(goal("SUPPLIERS", 2), f).recorded, 1); // only the ones with no purchase in 90 days
  assert.equal(goalProgress(goal("MAIL_REPLIES", 3), f).recorded, 2);
  assert.equal(goalProgress(goal("NEEDS", 3), f).recorded, 4);
  assert.equal(goalProgress(goal("PROPOSALS", 3), f).recorded, 2);
  assert.equal(goalProgress(goal("PROPOSALS", 3), f).counted, true);
});

test("an objective about ONE record counts only that record", () => {
  const f = facts({ contacted: ["a1"], quietContacted: [], prospectsDecided: ["p1"], suppliersTouched: ["s2"], repliesAnswered: ["m1"], proposalDeals: ["d1"], needs: 3 });
  assert.equal(goalProgress(goal("QUIET_CUSTOMERS", 1, { refKind: "ACCOUNT", refId: "a1" }), f).recorded, 1);
  assert.equal(goalProgress(goal("QUIET_CUSTOMERS", 1, { refKind: "ACCOUNT", refId: "a9" }), f).recorded, 0);
  assert.equal(goalProgress(goal("PROSPECTS", 1, { refKind: "PROSPECT", refId: "p1" }), f).recorded, 1);
  assert.equal(goalProgress(goal("SUPPLIERS", 1, { refKind: "SUPPLIER", refId: "s2" }), f).recorded, 1);
  assert.equal(goalProgress(goal("SUPPLIERS", 1, { refKind: "SUPPLIER", refId: "s1" }), f).recorded, 0);
  assert.equal(goalProgress(goal("MAIL_REPLIES", 1, { refKind: "MAIL", refId: "m1" }), f).recorded, 1);
  assert.equal(goalProgress(goal("PROPOSALS", 1, { refKind: "DEAL", refId: "d1" }), f).recorded, 1);
  // a record of another kind never counts by accident
  assert.equal(goalProgress(goal("QUIET_CUSTOMERS", 1, { refKind: "SUPPLIER", refId: "a1" }), f).recorded, 0);
  // a record of a kind this type has no fact for: SOLU says it cannot count it, instead of a silent zero
  const odd = goalProgress(goal("QUIET_CUSTOMERS", 1, { refKind: "SUPPLIER", refId: "a1" }), f);
  assert.deepEqual([odd.recorded, odd.counted], [0, false]);
  assert.equal(goalProgress(goal("NEEDS", 1, { refKind: "DEAL", refId: "d1" }), f).counted, false);
  // «Generar Necesidades» and «Enviar propuestas» about one customer count that customer's
  const g = facts({ needs: 3, needAccounts: ["a1", "a2", "a1"], proposals: 2, proposalAccounts: ["a2", "a2"], proposalDeals: ["d7", "d8"] });
  assert.deepEqual([goalProgress(goal("NEEDS", 2, { refKind: "ACCOUNT", refId: "a1" }), g).recorded, goalProgress(goal("NEEDS", 2, { refKind: "ACCOUNT", refId: "a9" }), g).recorded], [2, 0]);
  assert.deepEqual([goalProgress(goal("PROPOSALS", 2, { refKind: "ACCOUNT", refId: "a2" }), g).recorded, goalProgress(goal("PROPOSALS", 2, { refKind: "ACCOUNT", refId: "a1" }), g).recorded], [2, 0]);
  assert.equal(goalProgress(goal("PROPOSALS", 2, { refKind: "ACCOUNT", refId: "a2" }), g).counted, true);
});

test("«Otro» and what SOLU cannot count is marked by hand, and always shown apart as «marcado a mano»", () => {
  const p = goalProgress(goal("OTHER", 3, { manual: 2 }), facts({ needs: 9 }));
  assert.deepEqual(p, { recorded: 0, manual: 2, total: 2, target: 3, counted: false });
  assert.match(progressText(p, true), /^Llevas 2 de 3 · 2 marcados a mano$/);
  assert.match(progressText(p, false), /^2 of 3 so far · 2 marked by hand$/);
  const mixed = goalProgress(goal("NEEDS", 5, { manual: 1 }), facts({ needs: 2 }));
  assert.equal(mixed.total, 3);
  assert.equal(progressText(mixed, true), "Llevas 3 de 5 · 2 registrados en SOLU · 1 marcado a mano");
  assert.equal(progressText(goalProgress(goal("NEEDS", 5), facts({ needs: 2 })), true), "Llevas 2 de 5");
  assert.equal(goalProgress(goal("OTHER", 3, { manual: -4 }), NO_FACTS).manual, 0);
});

test("«Ya la atendí» counts as marked by hand, never as a fact, and never twice", () => {
  const f = facts({ repliesAnswered: ["m1"], repliesMarked: ["m1", "m2"] });
  const p = goalProgress(goal("MAIL_REPLIES", 3), f);
  assert.deepEqual([p.recorded, p.manual, p.total], [1, 1, 2]); // m1 was answered from SOLU: it is not counted again as marked
  const one = goalProgress(goal("MAIL_REPLIES", 1, { refKind: "MAIL", refId: "m2" }), f);
  assert.deepEqual([one.recorded, one.manual, one.total], [0, 1, 1]);
});

test("the target is a whole number from 1 to the limit", () => {
  assert.equal(clampTarget(0), 1);
  assert.equal(clampTarget(-3), 1);
  assert.equal(clampTarget(2.6), 3);
  assert.equal(clampTarget(99999), MONDAY.targetMax);
  assert.equal(clampTarget(Number.NaN), 1);
});

test("every list becomes its own type of objective, and every type has its words in both languages", () => {
  assert.deepEqual(GOAL_OF_LIST, { prospects: "PROSPECTS", quiet: "QUIET_CUSTOMERS", suppliers: "SUPPLIERS", mail: "MAIL_REPLIES" });
  for (const k of GOAL_KINDS) {
    assert.ok(GOAL[k].name.es && GOAL[k].name.en, k);
    if (k !== "OTHER") { assert.ok(GOAL[k].text(1).es && GOAL[k].text(2).en, k); assert.ok(GOAL[k].counts, k); }
  }
  assert.equal(GOAL.QUIET_CUSTOMERS.text(1).es, "Contactar 1 cliente inactivo");
  assert.equal(GOAL.QUIET_CUSTOMERS.text(3).es, "Contactar 3 clientes inactivos");
  assert.equal(GOAL.OTHER.counts, null);
});

// ---------- What SOLU suggests ----------

const none = { replies: 0, quiet: 0, prospects: 0, suppliers: 0, avgNeeds: null, avgProposals: null, have: [] as string[] };

test("SOLU never suggests an objective from nothing", () => {
  assert.deepEqual(suggestGoals(none), []);
  assert.deepEqual(suggestGoals({ ...none, avgNeeds: 0, avgProposals: 0 }), []);
});

test("it suggests five at most, what people are waiting for first, each with the fact it comes from", () => {
  const s = suggestGoals({ replies: 7, quiet: 12, prospects: 40, suppliers: 9, avgNeeds: 2.4, avgProposals: 1, have: [] });
  assert.equal(s.length, MONDAY.goalsSuggest);
  assert.deepEqual(s.map((x) => x.kind), ["MAIL_REPLIES", "QUIET_CUSTOMERS", "PROSPECTS", "SUPPLIERS", "NEEDS"]);
  assert.deepEqual(s.map((x) => x.target), [5, 3, 5, 2, 3]);
  for (const x of s) { assert.ok(x.why.es.length > 10 && x.why.en.length > 10); assert.ok(x.target >= 1); }
  assert.match(s[0].why.es, /7 respuestas/);
});

test("the target never asks for more than there is", () => {
  const s = suggestGoals({ ...none, replies: 1, quiet: 2, prospects: 1, suppliers: 1 });
  assert.deepEqual(s.map((x) => [x.kind, x.target]), [["MAIL_REPLIES", 1], ["QUIET_CUSTOMERS", 2], ["PROSPECTS", 1], ["SUPPLIERS", 1]]);
  assert.match(s[0].why.es, /^Tu lista tiene 1 respuesta sin atender\.$/);
  assert.match(s[1].why.es, /^Tu lista tiene 2 clientes con 45 días o más sin contacto\.$/);
  assert.match(s[1].why.en, /^Your list has 2 customers with 45 days or more with no contact\.$/);
});

test("a type that already has an objective this week is not suggested again", () => {
  const s = suggestGoals({ replies: 3, quiet: 3, prospects: 0, suppliers: 0, avgNeeds: 1.2, avgProposals: null, have: ["MAIL_REPLIES", "NEEDS"] });
  assert.deepEqual(s.map((x) => x.kind), ["QUIET_CUSTOMERS"]);
});

// ---------- Words ----------

test("the commitment reads as the person set it", () => {
  assert.equal(commitText(60, 480, true), "Cada lunes, 1 h desde las 08:00");
  assert.equal(commitText(90, 450, true), "Cada lunes, 1 h 30 desde las 07:30");
  assert.equal(commitText(45, 840, false), "Every Monday, 45 min from 14:00");
});

// ---------- The review of the week ----------

test("the last working day of a week: Friday; a holiday Friday or an absence moves it back", () => {
  assert.equal(iso(lastWorkDay(d("2027-01-04"))), "2027-01-08");
  assert.ok(isHoliday(d("2026-12-25")), "Friday 25 Dec 2026 is a holiday");
  assert.equal(iso(lastWorkDay(d("2026-12-21"))), "2026-12-24");
  assert.equal(iso(lastWorkDay(d("2026-12-21"), (x) => iso(x) === "2026-12-24")), "2026-12-23");
  assert.equal(lastWorkDay(d("2027-01-04"), () => true), null);
});

test("the week is ending from the person's last working day on, and stays so afterwards", () => {
  assert.equal(weekEnding(d("2026-12-21"), d("2026-12-23")), false);
  assert.equal(weekEnding(d("2026-12-21"), d("2026-12-24")), true);
  assert.equal(weekEnding(d("2026-12-21"), d("2026-12-28")), true);
  assert.equal(weekEnding(d("2027-01-04"), d("2027-01-07")), false);
  assert.equal(weekEnding(d("2027-01-04"), d("2027-01-08")), true);
  // a whole week away: there is no working day, so Friday
  assert.equal(weekEnding(d("2027-01-04"), d("2027-01-07"), () => true), false);
  assert.equal(weekEnding(d("2027-01-04"), d("2027-01-08"), () => true), true);
});

test("SOLU proposes met as soon as the target is reached, and waits for the end of the week for the rest", () => {
  const p = (total: number, target: number, counted = true) => ({ total, target, counted });
  assert.equal(proposeResult(p(3, 3), false), "MET");
  assert.equal(proposeResult(p(5, 3), false), "MET");
  assert.equal(proposeResult(p(1, 3), false), null, "the week is still going");
  assert.equal(proposeResult(p(0, 3), false), null);
  assert.equal(proposeResult(p(1, 3), true), "PARTIAL");
  assert.equal(proposeResult(p(0, 3), true), "MISSED");
});

test("where SOLU has no fact and nothing was marked, it proposes nothing: the person says how it went", () => {
  assert.equal(proposeResult({ total: 0, target: 2, counted: false }, true), null);
  assert.equal(proposeResult({ total: 1, target: 2, counted: false }, true), "PARTIAL", "what the person marked by hand is their own word");
  assert.equal(proposeResult({ total: 2, target: 2, counted: false }, true), "MET");
});

test("only what was partly met or not met can go on to the next Monday", () => {
  assert.equal(canCarry("PARTIAL"), true);
  assert.equal(canCarry("MISSED"), true);
  assert.equal(canCarry("MET"), false);
  assert.equal(canCarry(null), false);
});

test("it goes on to the week after the one reviewed, never to a week already gone", () => {
  const now = d("2027-01-11");
  assert.equal(iso(carryWeek(d("2027-01-11"), now)), "2027-01-18", "reviewing this week on its last day");
  assert.equal(iso(carryWeek(d("2027-01-04"), now)), "2027-01-11", "reviewing last week on Monday");
  assert.equal(iso(carryWeek(d("2026-12-14"), now)), "2027-01-11", "reviewing an older week");
});

test("the objective that goes on asks for what was left; SOLU's own words follow the number, the person's stay", () => {
  assert.deepEqual(carriedGoal({ kind: "QUIET_CUSTOMERS", text: "Contactar 3 clientes inactivos", target: 3 }, 1, true), { text: "Contactar 2 clientes inactivos", target: 2 });
  assert.deepEqual(carriedGoal({ kind: "QUIET_CUSTOMERS", text: "Contactar 3 clientes inactivos", target: 3 }, 2, true), { text: "Contactar 1 cliente inactivo", target: 1 });
  assert.deepEqual(carriedGoal({ kind: "PROSPECTS", text: "Explore 5 prospects", target: 5 }, 0, false), { text: "Explore 5 prospects", target: 5 });
  assert.deepEqual(carriedGoal({ kind: "PROSPECTS", text: "Explorar 5 prospectos", target: 5 }, 3, false), { text: "Explore 2 prospects", target: 2 }, "the words go to the person's language of today");
  assert.deepEqual(carriedGoal({ kind: "QUIET_CUSTOMERS", text: "Llamar a los de Barranquilla", target: 4 }, 1, true), { text: "Llamar a los de Barranquilla", target: 3 });
  assert.deepEqual(carriedGoal({ kind: "OTHER", text: "ZZ llamar a dos referidos", target: 2 }, 1, true), { text: "ZZ llamar a dos referidos", target: 1 });
  assert.deepEqual(carriedGoal({ kind: "PROSPECTS", text: "Explorar a Ana Ruiz (Planta 3)", target: 1 }, 0, true), { text: "Explorar a Ana Ruiz (Planta 3)", target: 1 });
  assert.equal(carriedGoal({ kind: "NEEDS", text: "Generar 2 Necesidades", target: 2 }, 9, true).target, 1, "never less than 1");
});

test("the figures kept when the week was closed are read back as they were", () => {
  const g = { target: 3, closedAt: null as Date | null, closedRecorded: null as number | null, closedManual: null as number | null, closedCounted: null as boolean | null };
  assert.equal(frozenProgress(g), null, "a week not closed has nothing kept");
  assert.deepEqual(frozenProgress({ ...g, closedAt: at("2027-01-08 17:10"), closedRecorded: 1, closedManual: 1, closedCounted: true }), { recorded: 1, manual: 1, total: 2, target: 3, counted: true });
  assert.deepEqual(frozenProgress({ ...g, closedAt: at("2027-01-08 17:10"), closedRecorded: 0, closedManual: 2, closedCounted: false }), { recorded: 0, manual: 2, total: 2, target: 3, counted: false });
  assert.equal(frozenProgress({ ...g, closedAt: at("2027-01-08 17:10") }), null, "an objective added after the closing has no kept figures");
});

test("how the week's objectives stand is told in one line, the ones still to confirm apart", () => {
  assert.deepEqual(reviewTally(["MET", "PARTIAL", null, "MISSED", "MET"]), { all: 5, met: 2, partial: 1, missed: 1, open: 1 });
  assert.equal(tallyText(["MET", "PARTIAL", null, "MISSED", "MET"], true), "5 objetivos: 2 cumplidos · 1 parcial · 1 no cumplido · 1 por confirmar");
  assert.equal(tallyText(["MET"], true), "1 objetivo: 1 cumplido");
  assert.equal(tallyText([null, null], false), "2 objectives: 2 to confirm");
  assert.equal(tallyText([], true), "");
});

test("the time of the session is told as it was: committed and real, and plainly when there is none", () => {
  const base = { committed: 60 as number | null, real: 0, held: false, state: "past" as const, paused: false, isCurrent: false };
  assert.equal(reviewTime({ ...base, real: 45, held: true, state: "done" }, true), "Te comprometiste a 1 h y tu sesión tuvo 45 min de tiempo real.");
  assert.equal(reviewTime({ ...base, real: 75, held: true, state: "done" }, false), "You committed 1 h and your session took 1 h 15 of real time.");
  assert.equal(reviewTime({ ...base, held: true, state: "done" }, true), "Te comprometiste a 1 h. Cerraste la sesión sin anotar tiempo real.");
  assert.equal(reviewTime(base, true), "Te comprometiste a 1 h. La sesión de esa semana no tiene tiempo real anotado.");
  assert.equal(reviewTime({ ...base, isCurrent: true, state: "late" }, true), "Te comprometiste a 1 h. La sesión aún no tiene tiempo real; la semana sigue.");
  assert.equal(reviewTime({ ...base, isCurrent: true, state: "removed" }, true), "Te comprometiste a 1 h. Quitaste el bloque de esta semana y la sesión no tiene tiempo real.");
  assert.equal(reviewTime({ ...base, state: "off" }, true), "Esa semana no tuvo un día hábil para ti, así que no hubo sesión.");
  assert.equal(reviewTime({ ...base, committed: null, state: "none" }, true), "Esa semana no tenías un compromiso en marcha.");
  assert.equal(reviewTime({ ...base, committed: null, state: "none", isCurrent: true }, true), "Aún no has definido tu compromiso.");
  assert.equal(reviewTime({ ...base, committed: null, state: "none", isCurrent: true, paused: true }, true), "Tu compromiso está en pausa.");
});

// ---------- What the leader sees (delivery 3) ----------

const cell = (o: Partial<TeamCell> = {}): TeamCell => ({ committed: 60, real: 0, held: false, state: "late", paused: false, week: "2027-01-04", isCurrent: true, goals: [], closed: false, ...o });
const never = () => false;

test("the time of a week is read from the rows alone, the same way for the person and for their leader", () => {
  const rows = [row("a", "2027-01-04")], w = d("2027-01-04"), wed = d("2027-01-06");
  // a commitment and no block yet: the committed time is the commitment's, nothing real, still to hold
  assert.deepEqual(weekSession({ rows, block: null, weekStart: w, today: wed, away: never }), { committed: 60, real: 0, held: false, state: "late", paused: false });
  // the block of that week speaks for the week: its own minutes, its real time
  assert.deepEqual(weekSession({ rows, block: block({ minutes: 90, done: true, result: "DONE", real: 45 }), weekStart: w, today: wed, away: never }), { committed: 90, real: 45, held: true, state: "done", paused: false });
  // real time told and the block still open: held, and not yet done
  assert.equal(weekSession({ rows, block: block({ real: 20 }), weekStart: w, today: wed, away: never }).held, true);
  // closed as «No fue necesario» with no time: not held
  assert.equal(weekSession({ rows, block: block({ done: true, result: "UNNEEDED" }), weekStart: w, today: wed, away: never }).held, false);
  // nobody is given a commitment they did not make
  assert.deepEqual(weekSession({ rows: [], block: null, weekStart: w, today: wed, away: never }), { committed: null, real: 0, held: false, state: "none", paused: false });
  // paused before the week: no committed time, and it says paused
  const paused = weekSession({ rows: [row("a", "2026-12-07", { pausedAt: at("2026-12-28 09:00") })], block: null, weekStart: w, today: wed, away: never });
  assert.equal(paused.committed, null);
  assert.equal(paused.paused, true);
  // a week before the commitment started has none
  assert.equal(weekSession({ rows, block: null, weekStart: d("2026-12-28"), today: wed, away: never }).committed, null);
  // a holiday Monday: the session waits for Tuesday, so on Monday it is still to come
  assert.equal(weekSession({ rows, block: null, weekStart: d("2027-01-11"), today: d("2027-01-11"), away: never }).state, "upcoming");
  // away the whole week: no working day, no session
  assert.equal(weekSession({ rows, block: null, weekStart: w, today: wed, away: () => true }).state, "off");
  // a week gone with no session
  assert.equal(weekSession({ rows, block: null, weekStart: w, today: d("2027-01-13"), away: never }).state, "past");
  // weekTime is the one definition both readings share
  const c = commitState(rows, w);
  assert.deepEqual(weekTime(c, null, "late"), { committed: 60, real: 0, held: false, state: "late", paused: false });
});

test("the committed time: a figure, «sin compromiso definido» in neutral words, or paused", () => {
  assert.deepEqual(teamCommitted(cell(), true), { text: hm(60), none: false });
  assert.deepEqual(teamCommitted(cell({ committed: null, state: "none" }), true), { text: "Sin compromiso definido", none: true });
  assert.deepEqual(teamCommitted(cell({ committed: null, state: "none" }), false), { text: "No commitment set", none: true });
  assert.deepEqual(teamCommitted(cell({ committed: null, state: "none", paused: true }), true), { text: "Compromiso en pausa", none: true });
  // a week gone only says there was none then: the pause of today is not carried back
  assert.equal(teamCommitted(cell({ committed: null, state: "none", paused: true, isCurrent: false }), true).text, "Sin compromiso definido");
});

test("the session and its real time, as facts: a week still going is «aún no», never a miss", () => {
  assert.deepEqual(teamSession(cell({ held: true, state: "done", real: 45 }), true), { text: "Hecha", held: true });
  assert.equal(teamSession(cell({ held: true, state: "done" }), false).text, "Held");
  assert.equal(teamSession(cell(), true).text, "Aún no; la semana sigue");
  assert.equal(teamSession(cell({ isCurrent: false, state: "past" }), true).text, "Sin sesión esa semana");
  assert.equal(teamSession(cell({ state: "off" }), true).text, "Sin día hábil esta semana");
  assert.equal(teamSession(cell({ state: "off", isCurrent: false }), true).text, "Sin día hábil esa semana");
  assert.equal(teamSession(cell({ committed: null, state: "none" }), true).text, "—");
  assert.equal(teamReal(cell({ real: 45, held: true }), true), hm(45));
  // closed with no time told: said as it is, not shown as zero
  assert.equal(teamReal(cell({ held: true }), true), "Sin tiempo anotado");
  assert.equal(teamReal(cell({ held: true }), false), "No time noted");
  assert.equal(teamReal(cell(), true), "—");
});

test("the objectives and the closing of the week, in one line each", () => {
  assert.equal(teamGoals(cell(), true), "Sin objetivos esta semana");
  assert.equal(teamGoals(cell({ isCurrent: false }), true), "Sin objetivos esa semana");
  assert.equal(teamGoals(cell({ isCurrent: false }), false), "No objectives that week");
  assert.equal(teamGoals(cell({ goals: ["MET", "PARTIAL", null] }), true), tallyText(["MET", "PARTIAL", null], true));
  assert.equal(teamGoals(cell({ goals: ["MET", "PARTIAL", null] }), true), "3 objetivos: 1 cumplido · 1 parcial · 1 por confirmar");
  assert.equal(teamClosed(cell({ closed: true }), true), "Cerró la semana");
  assert.equal(teamClosed(cell(), true), "No ha cerrado la semana");
  assert.equal(teamClosed(cell({ isCurrent: false }), true), "No cerró la semana");
  assert.equal(teamClosed(cell({ isCurrent: false }), false), "Did not close the week");
});

test("the team in counts of people: nobody is set beside anybody", () => {
  const cells = [cell({ held: true, goals: ["MET"], closed: true }), cell({ committed: null, state: "none" }), cell({ goals: [null, null] }), cell({ committed: null, state: "none", goals: ["MISSED"] })];
  assert.deepEqual(teamCounts(cells), { people: 4, committed: 2, held: 1, withGoals: 3, closed: 1 });
  assert.deepEqual(teamCounts([]), { people: 0, committed: 0, held: 0, withGoals: 0, closed: 0 });
});

test("a person's earlier weeks start at their first week with a commitment or with an objective", () => {
  const weeks = ["2027-01-25", "2027-01-18", "2027-01-11", "2027-01-04", "2026-12-28", "2026-12-21"];
  // the commitment started on a Wednesday: its week counts, the ones before say nothing about the person
  assert.deepEqual(historyWeeks(weeks, d("2027-01-13"), []), ["2027-01-25", "2027-01-18", "2027-01-11"]);
  // an objective set before any commitment also counts
  assert.deepEqual(historyWeeks(weeks, d("2027-01-13"), ["2027-01-04"]), ["2027-01-25", "2027-01-18", "2027-01-11", "2027-01-04"]);
  assert.deepEqual(historyWeeks(weeks, null, ["2027-01-18"]), ["2027-01-25", "2027-01-18"]);
  // neither: no earlier week is shown as «sin compromiso»
  assert.deepEqual(historyWeeks(weeks, null, []), []);
  // a commitment older than the weeks in view: all of them
  assert.deepEqual(historyWeeks(weeks, d("2026-06-01"), []), weeks);
  assert.equal(MONDAY.teamWeeks, 6);
});

test("each side reads what the other sees: the same list on the person's screen and on the leader's", () => {
  // what the person reads names what travels…
  for (const s of [WHO_SEES.es, WHO_SEES_REVIEW.es]) { assert.match(s, /Tu líder, Dirección Comercial y Gerencia ven solo/); assert.match(s, /real/); assert.match(s, /objetivos/); assert.match(s, /cómo quedaron/); }
  for (const s of [WHO_SEES.en, WHO_SEES_REVIEW.en]) { assert.match(s, /Your leader, the Commercial Director and Management see only/); assert.match(s, /real time/); assert.match(s, /objectives/); }
  // …and what never does
  for (const s of [WHO_SEES.es, LEADER_SEES.es, OWN_ROW.es]) { assert.match(s, /agenda/); assert.match(s, /otros bloques/); assert.match(s, /¿Qué pasó\?/); }
  for (const s of [WHO_SEES.en, LEADER_SEES.en, OWN_ROW.en]) { assert.match(s, /agenda/); assert.match(s, /other blocks/); assert.match(s, /What happened\?/); }
  assert.match(LEADER_SEES.es, /notas de cierre/);
  assert.match(LEADER_SEES.es, /lee en su propia pantalla lo mismo que tú ves/);
  // who reads the row, by name when Equipo has a leader on record
  assert.equal(seenBy([], true), "La leen Dirección Comercial y Gerencia. Hoy no tienes un líder registrado en Equipo.");
  assert.equal(seenBy(["Ana Ruiz"], true), "La leen Ana Ruiz (tu líder en Equipo), Dirección Comercial y Gerencia.");
  assert.equal(seenBy(["Ana Ruiz", "Luis Mora"], true), "La leen Ana Ruiz y Luis Mora (tus líderes en Equipo), Dirección Comercial y Gerencia.");
  assert.equal(seenBy(["Ana Ruiz"], false), "Ana Ruiz (your leader in Team), the Commercial Director and Management read it.");
  assert.equal(seenBy(["Ana Ruiz", "Luis Mora"], false), "Ana Ruiz and Luis Mora (your leaders in Team), the Commercial Director and Management read it.");
  assert.equal(UNCONFIRMED.es, "Por confirmar");
});

test("the tone: support, never control — no orders, no blame, no ranking between people", () => {
  const words: string[] = [WHO_SEES.es, WHO_SEES.en];
  // the leader's view
  words.push(LEADER_SEES.es, LEADER_SEES.en, TEAM_PURPOSE.es, TEAM_PURPOSE.en, OWN_ROW.es, OWN_ROW.en, UNCONFIRMED.es, UNCONFIRMED.en, seenBy([], true), seenBy([], false), seenBy(["A", "B"], true), seenBy(["A", "B"], false));
  for (const es of [true, false]) for (const isCurrent of [true, false]) for (const committed of [60, null]) for (const paused of [true, false]) for (const held of [true, false]) for (const state of ["done", "past", "late", "removed", "off", "none", "upcoming", "today"] as const) for (const closed of [true, false]) for (const goals of [[], ["MET", "PARTIAL", "MISSED", null]] as TeamCell["goals"][]) {
    const c = cell({ isCurrent, committed, paused, held, state, closed, goals });
    words.push(teamCommitted(c, es).text, teamSession(c, es).text, teamReal(c, es), teamGoals(c, es), teamClosed(c, es));
  }
  for (const l of Object.values(LIST)) words.push(l.name.es, l.name.en, l.empty.es, l.empty.en);
  for (const k of GOAL_KINDS) words.push(GOAL[k].name.es, GOAL[k].name.en, GOAL[k].text(2).es, GOAL[k].text(2).en, GOAL[k].one("X").es, GOAL[k].one("X").en, GOAL[k].counts?.es ?? "", GOAL[k].counts?.en ?? "");
  for (const s of suggestGoals({ replies: 7, quiet: 12, prospects: 40, suppliers: 9, avgNeeds: 2.4, avgProposals: 1, have: [] })) words.push(s.why.es, s.why.en);
  for (const s of suggestGoals({ replies: 1, quiet: 1, prospects: 1, suppliers: 1, avgNeeds: null, avgProposals: 3, have: [] })) words.push(s.why.es, s.why.en);
  // the review of the week
  words.push(WHO_SEES_REVIEW.es, WHO_SEES_REVIEW.en, tallyText(["MET", "PARTIAL", "MISSED", null], true), tallyText(["MET", "PARTIAL", "MISSED", null], false));
  for (const r of RESULTS) words.push(RESULT[r].name.es, RESULT[r].name.en);
  for (const state of ["done", "past", "late", "removed", "off", "none"] as const) for (const committed of [60, null]) for (const isCurrent of [true, false]) for (const real of [0, 45]) for (const paused of [true, false]) for (const es of [true, false]) words.push(reviewTime({ committed, real, held: real > 0, state, paused, isCurrent }, es));
  assert.doesNotMatch(words.join(" "), /\b(debes|deberías|tienes que|falla|fallaste|mal|incumpl\w*|atrasad\w*|peor|mejor que|ranking|puesto|must|should have|failed|bad|worse|behind|rank\w*)\b/i);
});

console.log(process.exitCode ? `monday-rules: ${passed} passed, some failed` : `monday-rules: ${passed} checks passed`);
