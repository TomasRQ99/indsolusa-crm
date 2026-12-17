// Several quotes of one Need, each from its own source (src/lib/quote-options.ts). Run: npm run test:quotes
import assert from "node:assert/strict";
import { closedAs, figureQuote, followsNeed, liveOptions, needNumber, needQuote, needRefused, needSource, presentedMoment, sourceKey, sourceShort, type OptQuote } from "../src/lib/quote-options";

let passed = 0;
const test = (name: string, f: () => void) => { try { f(); passed++; } catch (e) { console.error(`FAIL ${name}\n  ${(e as Error).message}`); process.exitCode = 1; } };
const day = (n: number) => new Date(Date.UTC(2026, 11, n));
const q = (number: string, status: string, source: string | null, made: number, shown: number | null = null, rev = 0): OptQuote => ({ number, status, supplyPrimary: source, createdAt: new Date(day(made).getTime() + Number(number.slice(-2)) * 60000 + rev * 1000), presentedAt: shown ? day(shown) : null, rev });

test("the same source written with other capitals, accents or spaces is the same source", () => {
  assert.equal(sourceKey("Distribuidor  México, S.A."), sourceKey("distribuidor mexico s.a"));
  assert.notEqual(sourceKey("ACME"), sourceKey("ACME · reacondicionada"));
  assert.equal(sourceKey(null), "");
  assert.equal(sourceShort("  \nACME Pumps\nmás texto"), "ACME Pumps");
  assert.equal(sourceShort(""), null);
  assert.ok(sourceShort("palabra ".repeat(20), 30)!.length <= 31);
});

test("the first quote takes the source the Need already has", () => {
  assert.equal(needSource(null, "ACME Pumps"), "ACME Pumps");
  assert.equal(needSource(null, null), null);
  assert.equal(needSource("Fuente (internet): ACME Pumps (US) · https://acme.com/x · precio visto USD 10.00", "ACME Pumps"), "ACME Pumps");
  assert.equal(needSource("Fuente (internet): Beta (DE) · https://beta.de/x · precio visto EUR 10.00", "ACME Pumps"), "Beta (DE)");
  assert.equal(needSource("ProMinent, distribuidor en Miami\notra línea", null), "ProMinent, distribuidor en Miami");
});

test("one quote: the Need follows it, as always", () => {
  assert.equal(needNumber([q("01", "DRAFT", null, 1)]), "01");
  assert.equal(needNumber([q("01", "SUPERSEDED", null, 1, 2), q("01", "PRESENTED", null, 3, 4, 1)]), "01");
  assert.equal(needNumber([]), null);
  assert.equal(needNumber([q("01", "DECLINED", null, 1, 2)]), null);
});

test("a second option from another source never takes the Need over", () => {
  const a = q("01", "PRESENTED", "ACME", 1, 2), b = q("02", "PRESENTED", "Beta", 3, 4);
  assert.equal(needNumber([a, b]), "01"); assert.equal(needNumber([b, a]), "01");
  assert.equal(followsNeed(a, [a, b]), true); assert.equal(followsNeed(b, [a, b]), false);
  // not even through a revision of the second option, nor when both went out the same day
  assert.equal(needNumber([a, q("02", "SUPERSEDED", "Beta", 3, 4), q("02", "PRESENTED", "Beta", 5, 6, 1)]), "01");
  assert.equal(needNumber([q("02", "PRESENTED", "Beta", 3, 4), q("01", "PRESENTED", "ACME", 1, 4)]), "01");
  // a revision of the first option presented after the second one is still the first option
  const r = needQuote([q("01", "SUPERSEDED", "ACME", 1, 2), q("01", "PRESENTED", "ACME", 5, 6, 1), b])!;
  assert.equal(r.number, "01"); assert.equal(r.rev, 1);
});

test("a newer quote from the same source replaces the first (as before this change)", () => {
  assert.equal(needNumber([q("01", "PRESENTED", "ACME", 1, 2), q("02", "PRESENTED", "acme", 3, 4)]), "02");
  // quotes made before sources were kept have none written: the last one presented counts, exactly as it did
  assert.equal(needNumber([q("01", "PRESENTED", null, 1, 2), q("02", "PRESENTED", null, 3, 4)]), "02");
});

test("a draft from another source does not touch the Need while another quote is out", () => {
  const a = q("01", "PRESENTED", "ACME", 1, 2), b = q("02", "DRAFT", "Beta", 3);
  assert.equal(needNumber([a, b]), "01"); assert.equal(followsNeed(b, [a, b]), false);
  assert.equal(followsNeed(q("03", "DRAFT", "ACME", 4), [a, b, q("03", "DRAFT", "ACME", 4)]), true);
  assert.equal(needNumber([q("01", "DRAFT", "ACME", 1), q("02", "DRAFT", "Beta", 3)]), "01");
});

test("the customer's choice wins, whichever it is", () => {
  const qs = [q("01", "SUPERSEDED", "ACME", 1, 2), q("02", "ACCEPTED", "Beta", 3, 4)];
  assert.equal(needNumber(qs), "02"); assert.equal(closedAs(qs[0], qs), "NOT_CHOSEN"); assert.equal(closedAs(qs[1], qs), null);
  assert.equal(needRefused(qs), false); assert.equal(figureQuote(qs)!.number, "02");
});

test("when the first option is ruled out, the Need moves to the one still waiting", () => {
  const qs = [q("01", "SUPERSEDED", "ACME", 1, 2), q("02", "PRESENTED", "Beta", 3, 4)];
  assert.equal(needNumber(qs), "02"); assert.equal(closedAs(qs[0], qs), "NOT_CHOSEN");
});

test("two options presented the same day: the Need follows the one presented first, not the one written first", () => {
  const a = q("01", "DRAFT", "ACME", 1), b = q("02", "DRAFT", "Beta", 2);
  b.status = "PRESENTED"; b.presentedAt = presentedMoment(day(5), [a, b]);
  assert.equal(b.presentedAt.getTime(), day(5).getTime());
  a.status = "PRESENTED"; a.presentedAt = presentedMoment(day(5), [a, b]);
  assert.equal(a.presentedAt.toISOString().slice(0, 10), "2026-12-05");
  assert.equal(needNumber([a, b]), "02");
  // a day before or after is just that day
  assert.equal(presentedMoment(day(6), [a, b]).getTime(), day(6).getTime());
  assert.equal(presentedMoment(day(4), [a, b]).getTime(), day(4).getTime());
});

test("why a closed quote was closed", () => {
  const qs = [q("01", "SUPERSEDED", "A", 1, 2), q("01", "PRESENTED", "A", 3, 4, 1), q("02", "SUPERSEDED", "B", 3), q("03", "SUPERSEDED", "C", 3, 4), q("03", "DRAFT", "C", 5, null, 1)];
  assert.deepEqual(qs.map((x) => closedAs(x, qs)), ["REPLACED", null, "DISCARDED", "NOT_CHOSEN", null]);
});

test("a Need counts as refused only when no option is left", () => {
  assert.equal(needRefused([{ status: "DECLINED" }]), true);
  assert.equal(needRefused([{ status: "DECLINED" }, { status: "PRESENTED" }]), false);
  assert.equal(needRefused([{ status: "DECLINED" }, { status: "ACCEPTED" }]), false);
  assert.equal(needRefused([{ status: "SUPERSEDED" }]), false);
});

test("the options shown: one row per number, oldest first, with the revision being prepared", () => {
  const qs = [q("02", "PRESENTED", "B", 3, 4), q("01", "PRESENTED", "A", 1, 2), q("01", "DRAFT", "A", 5, null, 1), q("03", "DRAFT", "C", 6), q("04", "DECLINED", "D", 1, 2), q("05", "SUPERSEDED", "E", 1, 2)];
  const o = liveOptions(qs);
  assert.deepEqual(o.map((x) => x.number), ["01", "02", "03"]);
  assert.equal(o[0].q.status, "PRESENTED"); assert.equal(o[0].draft!.rev, 1); assert.equal(o[1].draft, null); assert.equal(o[2].q.status, "DRAFT");
});

test("statistics: one figure per Need, never the sum nor the last option", () => {
  const a = q("01", "PRESENTED", "ACME", 1, 2), b = q("02", "PRESENTED", "Beta", 3, 4);
  assert.equal(figureQuote([a, b])!.number, "01");
  // nothing alive: the last one presented, as it was
  assert.equal(figureQuote([q("01", "DECLINED", "ACME", 1, 2), q("02", "DECLINED", "Beta", 3, 4)])!.number, "02");
  assert.equal(figureQuote([]), null);
});

console.log(`${passed} checks of the quote options passed`);
