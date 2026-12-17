// Documents asked of accounting for a delivery (src/lib/doc-request.ts) and how they hold a dispatch
// (src/lib/dispatch-rules.ts). Run: npm run test:docs
import assert from "node:assert/strict";
import { afterAction, docTargets, noLongerFits, docsStateOf, missingDocs, pickRequest, sameLines, wantsOf, WANTS, type DocAction, type DocLine } from "../src/lib/doc-request";
import { canDispatch, dispatchState, leavesWithoutDocs, type StateIn } from "../src/lib/dispatch-rules";

let passed = 0;
const test = (name: string, f: () => void) => { try { f(); passed++; } catch (e) { console.error(`FAIL ${name}\n  ${(e as Error).message}`); process.exitCode = 1; } };
const L = (id: string, qty: number): DocLine => ({ dealItemId: id, code: id.toUpperCase(), description: id, qty });
const day = (n: number) => new Date(Date.UTC(2026, 11, n));
const F = (state: string, more: Partial<Parameters<typeof afterAction>[0]> = {}) => ({ state, takenById: null, wantsInvoice: true, left: false, invoiced: false, ...more });
const all: DocAction[] = ["TAKE", "SAVE", "READY", "RETURN", "ANSWER", "ADD_INVOICE", "CANCEL"];

test("what is missing is named one by one, only for what was asked", () => {
  const none = { remisionNumber: null, invoiceNumber: null, files: [] };
  assert.deepEqual(missingDocs({ wantsRemision: true, wantsInvoice: true, ...none }), ["remision-number", "remision-file", "invoice-number", "invoice-file"]);
  assert.deepEqual(missingDocs({ wantsRemision: true, wantsInvoice: false, ...none }), ["remision-number", "remision-file"]);
  assert.deepEqual(missingDocs({ wantsRemision: false, wantsInvoice: true, remisionNumber: null, invoiceNumber: "  ", files: [{ kind: "INVOICE" }] }), ["invoice-number"]);
  assert.deepEqual(missingDocs({ wantsRemision: true, wantsInvoice: true, remisionNumber: "R-1", invoiceNumber: "FE-1", files: [{ kind: "REMISION" }, { kind: "OTHER" }] }), ["invoice-file"]);
  assert.deepEqual(missingDocs({ wantsRemision: true, wantsInvoice: true, remisionNumber: "R-1", invoiceNumber: "FE-1", files: [{ kind: "REMISION" }, { kind: "INVOICE" }] }), []);
});
test("the words for what was asked", () => {
  assert.equal(wantsOf({ wantsRemision: true, wantsInvoice: true }), WANTS.BOTH);
  assert.equal(wantsOf({ wantsRemision: false, wantsInvoice: true }), WANTS.INVOICE);
  assert.equal(wantsOf({ wantsRemision: true, wantsInvoice: false }), WANTS.REMISION);
});
test("the usual road: requested, taken, ready", () => {
  assert.equal(afterAction(F("REQUESTED"), "TAKE"), "IN_PROGRESS");
  assert.equal(afterAction(F("REQUESTED"), "SAVE"), "IN_PROGRESS");
  assert.equal(afterAction(F("IN_PROGRESS"), "READY"), "READY");
  assert.equal(afterAction(F("READY"), "READY"), null);
});
test("a question and its answer", () => {
  assert.equal(afterAction(F("IN_PROGRESS", { takenById: "a" }), "RETURN"), "RETURNED");
  assert.equal(afterAction(F("RETURNED", { takenById: "a" }), "ANSWER"), "IN_PROGRESS");
  assert.equal(afterAction(F("RETURNED"), "ANSWER"), "REQUESTED");
  assert.equal(afterAction(F("RETURNED"), "READY"), null);
  assert.equal(afterAction(F("IN_PROGRESS"), "ANSWER"), null);
});
test("only the delivery note first, the invoice later, also after the delivery", () => {
  assert.equal(afterAction(F("READY", { wantsInvoice: false, takenById: "a", left: true }), "ADD_INVOICE"), "IN_PROGRESS");
  assert.equal(afterAction(F("READY", { wantsInvoice: false }), "ADD_INVOICE"), "REQUESTED");
  assert.equal(afterAction(F("IN_PROGRESS", { wantsInvoice: false }), "ADD_INVOICE"), "IN_PROGRESS");
  assert.equal(afterAction(F("RETURNED", { wantsInvoice: false }), "ADD_INVOICE"), "RETURNED");
  assert.equal(afterAction(F("READY", { wantsInvoice: true }), "ADD_INVOICE"), null);
  assert.equal(afterAction(F("READY", { wantsInvoice: false, invoiced: true }), "ADD_INVOICE"), null);
});
test("a correction after ready, until the invoice is recorded", () => {
  assert.equal(afterAction(F("READY"), "SAVE"), "READY");
  assert.equal(afterAction(F("READY", { left: true }), "SAVE"), "READY");
  assert.equal(afterAction(F("READY", { invoiced: true }), "SAVE"), null);
});
test("cancelling: never once the goods left, and nothing happens to a cancelled one", () => {
  assert.equal(afterAction(F("READY"), "CANCEL"), "CANCELLED");
  assert.equal(afterAction(F("REQUESTED", { left: true }), "CANCEL"), null);
  for (const a of all) assert.equal(afterAction(F("CANCELLED"), a), null, a);
});
test("documents of a dispatch: none, waiting, ready; a cancelled one does not count", () => {
  assert.equal(docsStateOf([]), "NONE");
  assert.equal(docsStateOf([{ state: "CANCELLED" }]), "NONE");
  for (const s of ["REQUESTED", "IN_PROGRESS", "RETURNED"]) assert.equal(docsStateOf([{ state: s }]), "WAITING");
  assert.equal(docsStateOf([{ state: "READY" }, { state: "CANCELLED" }]), "READY");
  assert.equal(docsStateOf([{ state: "READY" }, { state: "REQUESTED" }]), "WAITING");
});
test("the same units, in any order", () => {
  assert.ok(sameLines([L("a", 2), L("b", 1)], [L("b", 1), L("a", 2)]));
  assert.ok(sameLines([L("a", 1), L("a", 1)], [L("a", 2)]));
  assert.ok(sameLines([L("a", 2), L("b", 0)], [L("a", 2)]));
  assert.ok(sameLines([], []));
  assert.ok(!sameLines([L("a", 2)], [L("a", 1)]));
  assert.ok(!sameLines([L("a", 2)], [L("a", 2), L("b", 1)]));
});
test("which request goes with a new dispatch", () => {
  const r = (id: string, n: number, lines: DocLine[], more = {}) => ({ id, state: "READY", dispatchOrderId: null, deliveryId: null, requestedAt: day(n), lines, ...more });
  const xs = [r("later", 9, [L("a", 2)]), r("older", 3, [L("a", 2)]), r("other", 1, [L("a", 5)]), r("gone", 1, [L("a", 2)], { state: "CANCELLED" }), r("taken", 1, [L("a", 2)], { dispatchOrderId: "x" })];
  assert.equal(pickRequest(xs, [L("a", 2)])?.id, "older");
  assert.equal(pickRequest(xs, [L("a", 3)]), null);
});
test("what can be asked for: each dispatch without documents, and what is left outside", () => {
  const items = [{ id: "a", code: "A", description: "a", qty: 10 }];
  const base = { items, orders: [], deliveries: [], requests: [] };
  assert.deepEqual(docTargets(base).map((x) => [x.kind, x.lines[0].qty]), [["OPEN", 10]]);
  const order = { id: "o1", code: "DSP-1", cancelled: false, delivered: false, lines: [L("a", 4)] };
  assert.deepEqual(docTargets({ ...base, orders: [order] }).map((x) => [x.kind, x.id, x.lines[0].qty]), [["ORDER", "o1", 4], ["OPEN", null, 6]]);
  assert.deepEqual(docTargets({ ...base, orders: [order], requests: [{ state: "REQUESTED", dispatchOrderId: "o1", deliveryId: null, lines: [L("a", 4)] }] }).map((x) => x.kind), ["OPEN"]);
  assert.deepEqual(docTargets({ ...base, orders: [{ ...order, cancelled: true }] }).map((x) => [x.kind, x.lines[0].qty]), [["OPEN", 10]]);
  assert.deepEqual(docTargets({ ...base, requests: [{ state: "REQUESTED", dispatchOrderId: null, deliveryId: null, lines: [L("a", 10)] }] }), []);
  assert.deepEqual(docTargets({ ...base, requests: [{ state: "CANCELLED", dispatchOrderId: null, deliveryId: null, lines: [L("a", 10)] }] }).length, 1);
});
test("a delivery with no documents can still ask for its invoice, until it has one", () => {
  const items = [{ id: "a", code: "A", description: "a", qty: 10 }];
  const del = { id: "d1", code: "REM-1", invoiced: false, lines: [{ dealItemId: "a", qty: 10 }] };
  assert.deepEqual(docTargets({ items, orders: [], deliveries: [del], requests: [] }).map((x) => [x.kind, x.lines[0].code]), [["DELIVERY", "A"]]);
  assert.deepEqual(docTargets({ items, orders: [], deliveries: [{ ...del, invoiced: true }], requests: [] }), []);
  assert.deepEqual(docTargets({ items, orders: [], deliveries: [del], requests: [{ state: "READY", dispatchOrderId: null, deliveryId: "d1", lines: [L("a", 10)] }] }), []);
});
test("documents made for other units than the ones that went are noticed", () => {
  const its = [{ id: "a", qty: 10 }], free = { state: "READY", dispatchOrderId: null, deliveryId: null, lines: [L("a", 10)] };
  assert.ok(!noLongerFits(free, its, []));
  assert.ok(noLongerFits(free, its, [{ dealItemId: "a", qty: 4 }]));
  assert.ok(!noLongerFits({ ...free, lines: [L("a", 6)] }, its, [{ dealItemId: "a", qty: 4 }]));
  assert.ok(!noLongerFits({ ...free, deliveryId: "d1" }, its, [{ dealItemId: "a", qty: 10 }]));
  assert.ok(!noLongerFits({ ...free, state: "CANCELLED" }, its, [{ dealItemId: "a", qty: 4 }]));
  assert.ok(!noLongerFits({ ...free, lines: [] }, [], []));
});
test("a Need with no product lines: one request for the whole delivery", () => {
  assert.deepEqual(docTargets({ items: [], orders: [], deliveries: [], requests: [] }), [{ kind: "OPEN", id: null, code: null, lines: [] }]);
  assert.deepEqual(docTargets({ items: [], orders: [], deliveries: [], requests: [{ state: "REQUESTED", dispatchOrderId: null, deliveryId: null, lines: [] }] }), []);
});
const S = (more: Partial<StateIn> = {}): StateIn => ({ cancelled: false, hasInstruction: true, reqs: [], checks: {}, customerHold: false, scheduledFor: null, dispatchedAt: null, deliveredAt: null, entryRequired: false, entryRef: null, invoiced: false, docs: "NONE", ...more });
test("a dispatch waits for its documents, but it can leave with a reason", () => {
  assert.equal(dispatchState(S()).key, "READY_TO_SCHEDULE");
  assert.equal(dispatchState(S({ docs: "WAITING" })).key, "WAITING_DOCUMENTS");
  assert.equal(dispatchState(S({ docs: "READY", scheduledFor: day(1) })).key, "SCHEDULED");
  assert.ok(canDispatch(S({ docs: "WAITING" })));
  assert.ok(leavesWithoutDocs(S({ docs: "WAITING" })));
  assert.ok(!leavesWithoutDocs(S({ docs: "READY" })));
  assert.ok(!leavesWithoutDocs(S()));
});
test("the stops that already existed still stop it", () => {
  assert.ok(!canDispatch(S({ hasInstruction: false, docs: "WAITING" })));
  assert.equal(dispatchState(S({ hasInstruction: false, docs: "WAITING" })).key, "INSTRUCTION_PENDING");
  const reqs = [{ id: "r", phase: "BEFORE_DISPATCH", text: "cita" }];
  assert.ok(!canDispatch(S({ reqs, docs: "READY" })));
  assert.deepEqual(dispatchState(S({ reqs, docs: "READY" })).missing.map((m) => m.id), ["r"]);
  assert.equal(dispatchState(S({ dispatchedAt: day(2), docs: "WAITING" })).key, "DISPATCHED");
  assert.equal(dispatchState(S({ dispatchedAt: day(2), deliveredAt: day(3), docs: "WAITING" })).key, "INVOICE_READY");
});

console.log(`${passed} checks passed${process.exitCode ? ", with failures above" : ""}.`);
