// The status of a supplier order and its next step (src/lib/order-status.ts). Run: npm run test:status
import assert from "node:assert/strict";
import { countByStatus, isOpen, itemsOfOrder, matchesSearch, nextText, orderStatus, STATUS, STATUSES, type StatusIn } from "../src/lib/order-status";

let passed = 0;
const test = (name: string, f: () => void) => { try { f(); passed++; } catch (e) { console.error(`FAIL ${name}\n  ${(e as Error).message}`); process.exitCode = 1; } };
const day = (n: number) => new Date(Date.UTC(2026, 11, n));
const NONE = { state: "NONE" as const, since: null, ref: null };
const IN = (more: Partial<StatusIn> = {}): StatusIn => ({
  now: day(20), cancelledAt: null, cancelOpen: null, stock: false, local: false, createdAt: day(1), releasedAt: null, sentAt: null, confirmedAt: null, shipBy: day(10),
  milestones: [], firstPaidAt: null, shippedAt: null, shipment: null, partReceivedAt: null, receivedAt: null,
  docs: { ...NONE }, dispatch: { ...NONE }, delivered: { state: "NONE", since: null }, invoiced: false, closedAt: null, ...more,
});
const S = (more: Partial<StatusIn> = {}) => orderStatus(IN(more));
const released = { releasedAt: day(2) }, sent = { ...released, sentAt: day(3) }, confirmed = { ...sent, confirmedAt: day(4) };
const advance = { label: "Anticipo 50 %", paid: false, stopped: false, dueBy: day(5) }, balance = { label: "Saldo 50 %", paid: false, stopped: false, dueBy: day(10) };
const received = { ...confirmed, shippedAt: day(6), receivedAt: day(9) };
const ship = { id: "s1", code: "SHP-1", direct: false, carrierDeliveredAt: null };

test("every status has words in both languages and a colour", () => {
  assert.equal(STATUSES.length, 12);
  for (const s of STATUSES) assert.ok(STATUS[s].es && STATUS[s].en && STATUS[s].sig, s);
});

test("draft: release it", () => {
  const r = S(); assert.equal(r.status, "DRAFT"); assert.equal(r.next?.key, "RELEASE"); assert.equal(r.next?.place, "ORDER"); assert.deepEqual(r.since, day(1));
});

test("released, not sent: send it", () => {
  const r = S(released); assert.equal(r.status, "RELEASED"); assert.equal(r.next?.key, "SEND"); assert.deepEqual(r.since, day(2));
});

test("sent: the supplier's confirmation comes first, then the payment due before it ships", () => {
  assert.equal(S(sent).status, "SENT"); assert.equal(S(sent).next?.key, "CONFIRM");
  const r = S({ ...confirmed, milestones: [advance, balance] });
  assert.equal(r.status, "SENT"); assert.equal(r.next?.key, "PAY"); assert.equal(r.next?.label, "Anticipo 50 %");
  assert.equal(nextText(r.next!, true), "Pagar «Anticipo 50 %»");
});

test("paid: a confirmed payment makes it paid; the balance due at dispatch is the next step", () => {
  const r = S({ ...confirmed, firstPaidAt: day(5), milestones: [{ ...advance, paid: true }, balance] });
  assert.equal(r.status, "PAID"); assert.deepEqual(r.since, day(5)); assert.equal(r.next?.key, "PAY"); assert.equal(r.next?.label, "Saldo 50 %");
});

test("a milestone due after the ship-by date is credit: it does not hold the shipment", () => {
  const credit = { label: "Saldo a 30 días", paid: false, stopped: false, dueBy: day(40) };
  const r = S({ ...confirmed, firstPaidAt: day(5), milestones: [{ ...advance, paid: true }, credit], now: day(8) });
  assert.equal(r.next?.key, "SHIP"); assert.equal(r.next?.place, "NEED_SHIPMENTS");
});

test("a milestone due on the ship-by day, at a later hour, is still paid before shipping", () => {
  const sameDay = { ...balance, dueBy: new Date(day(10).getTime() + 15 * 3600e3) };
  const r = S({ ...confirmed, firstPaidAt: day(5), milestones: [{ ...advance, paid: true }, sameDay], now: day(8) });
  assert.equal(r.next?.key, "PAY"); assert.equal(r.next?.label, "Saldo 50 %");
});

test("nothing to pay before shipping: an import waits for its shipment, a local purchase for the warehouse", () => {
  assert.equal(S(confirmed).next?.key, "SHIP");
  assert.equal(S({ ...confirmed, local: true }).next?.key, "RECEIVE_WHEN");
});

test("in transit: follow the shipment, or receive it once the carrier delivered", () => {
  let r = S({ ...confirmed, shippedAt: day(6), shipment: ship });
  assert.equal(r.status, "IN_TRANSIT"); assert.equal(r.next?.key, "FOLLOW"); assert.equal(r.next?.ref?.code, "SHP-1"); assert.equal(nextText(r.next!, false), "Follow shipment SHP-1");
  r = S({ ...confirmed, shippedAt: day(6), shipment: { ...ship, carrierDeliveredAt: day(8) } });
  assert.equal(r.next?.key, "RECEIVE"); assert.equal(r.next?.place, "ORDER_RECEIPT");
  r = S({ ...confirmed, shippedAt: day(6) });
  assert.equal(r.status, "IN_TRANSIT"); assert.equal(r.next?.key, "RECEIVE_WHEN");
});

test("a registered shipment counts as in transit even with no date", () => {
  assert.equal(S({ ...confirmed, shipment: ship }).status, "IN_TRANSIT");
});

test("straight to the customer: confirm the customer received it", () => {
  const r = S({ ...confirmed, shippedAt: day(6), shipment: { ...ship, direct: true } });
  assert.equal(r.status, "IN_TRANSIT"); assert.equal(r.next?.key, "CUSTOMER_RECEIPT"); assert.equal(r.next?.place, "SHIPMENT");
});

test("part received: still in transit, partial, receive the rest", () => {
  const r = S({ ...confirmed, shippedAt: day(6), partReceivedAt: day(8) });
  assert.equal(r.status, "IN_TRANSIT"); assert.equal(r.partial, true); assert.equal(r.next?.key, "RECEIVE_REST");
});

test("in the warehouse: request documents or create the dispatch", () => {
  const r = S(received);
  assert.equal(r.status, "IN_WAREHOUSE"); assert.deepEqual(r.since, day(9)); assert.equal(r.next?.key, "DOCS_OR_DISPATCH"); assert.equal(r.next?.place, "NEED_DISPATCH");
  const p = S({ ...received, dispatch: { state: "PLANNED", since: day(10), ref: { id: "o1", code: "DSP-1" } } });
  assert.equal(p.status, "IN_WAREHOUSE"); assert.equal(p.next?.key, "DISPATCH_GO"); assert.equal(nextText(p.next!, true), "Despachar DSP-1");
});

test("documents asked before the goods arrived do not jump ahead of them", () => {
  const r = S({ ...confirmed, shippedAt: day(6), shipment: ship, docs: { state: "OPEN", since: day(7), ref: { id: "r", code: "DOC-1" } } });
  assert.equal(r.status, "IN_TRANSIT");
});

test("documents: requested, returned with a question, ready", () => {
  const ref = { id: "r1", code: "DOC-1" };
  let r = S({ ...received, docs: { state: "OPEN", since: day(10), ref } });
  assert.equal(r.status, "DOCS_REQUESTED"); assert.equal(r.next?.key, "DOCS_WAIT"); assert.equal(r.next?.place, "DOC_REQUEST"); assert.equal(nextText(r.next!, true), "Contabilidad prepara DOC-1");
  r = S({ ...received, docs: { state: "RETURNED", since: day(11), ref } });
  assert.equal(r.status, "DOCS_REQUESTED"); assert.equal(r.next?.key, "DOCS_ANSWER"); assert.equal(r.next?.place, "NEED_DOCS");
  r = S({ ...received, docs: { state: "READY", since: day(12), ref } });
  assert.equal(r.status, "DOCS_READY"); assert.deepEqual(r.since, day(12)); assert.equal(r.next?.key, "DISPATCH_NEW");
  r = S({ ...received, docs: { state: "READY", since: day(12), ref }, dispatch: { state: "PLANNED", since: day(12), ref: { id: "o", code: "DSP-2" } } });
  assert.equal(r.next?.key, "DISPATCH_GO");
});

test("dispatched: record the delivery of that dispatch", () => {
  const r = S({ ...received, docs: { state: "READY", since: day(12), ref: null }, dispatch: { state: "LEFT", since: day(13), ref: { id: "o", code: "DSP-3" } } });
  assert.equal(r.status, "DISPATCHED"); assert.deepEqual(r.since, day(13)); assert.equal(r.next?.key, "DELIVER"); assert.equal(r.next?.ref?.code, "DSP-3");
});

test("a dispatch that left counts even when the warehouse receipt was not recorded", () => {
  assert.equal(S({ ...confirmed, dispatch: { state: "LEFT", since: day(13), ref: null } }).status, "DISPATCHED");
});

test("delivered: the invoice first, then closing the order", () => {
  let r = S({ ...received, delivered: { state: "FULL", since: day(14) } });
  assert.equal(r.status, "DELIVERED"); assert.deepEqual(r.since, day(14)); assert.equal(r.next?.key, "INVOICE"); assert.equal(r.next?.place, "BILLING");
  r = S({ ...received, delivered: { state: "FULL", since: day(14) }, invoiced: true });
  assert.equal(r.next?.key, "CLOSE"); assert.equal(r.next?.place, "CLOSING");
});

test("two partial deliveries: the order shows where the rest is", () => {
  let r = S({ ...received, delivered: { state: "PARTIAL", since: day(14) } });
  assert.equal(r.status, "IN_WAREHOUSE"); assert.equal(r.partial, true); assert.equal(r.next?.key, "DOCS_OR_DISPATCH");
  r = S({ ...received, delivered: { state: "PARTIAL", since: day(14) }, dispatch: { state: "LEFT", since: day(15), ref: { id: "o", code: "DSP-4" } } });
  assert.equal(r.status, "DISPATCHED"); assert.equal(r.partial, true);
  r = S({ ...confirmed, delivered: { state: "PARTIAL", since: day(14) } });
  assert.equal(r.status, "IN_WAREHOUSE", "what was delivered was at home, so the rest is counted from there");
});

test("closed and cancelled end it, with nothing next", () => {
  let r = S({ ...received, delivered: { state: "FULL", since: day(14) }, invoiced: true, closedAt: day(16) });
  assert.equal(r.status, "CLOSED"); assert.equal(r.next, null); assert.deepEqual(r.since, day(16)); assert.equal(isOpen(r), false);
  r = S({ ...received, cancelledAt: day(7), closedAt: day(16) });
  assert.equal(r.status, "CANCELLED"); assert.equal(r.next, null); assert.equal(isOpen(r), false);
});

test("a cancelled order points to what it left to settle, the bank's answer first", () => {
  const pay = { id: "p1", code: "Anticipo 50 %" };
  let r = S({ ...confirmed, firstPaidAt: day(5), cancelledAt: day(9), cancelOpen: { kind: "BANK", ref: pay } });
  assert.equal(r.status, "CANCELLED"); assert.deepEqual(r.since, day(9)); assert.equal(r.alert, null);
  assert.equal(r.next?.key, "RESOLVE_BANK"); assert.equal(r.next?.place, "TREASURY"); assert.equal(r.next?.ref?.id, "p1");
  assert.equal(nextText(r.next!, true), "Tesorería registra la respuesta del banco («Anticipo 50 %»)");
  r = S({ ...confirmed, cancelledAt: day(9), cancelOpen: { kind: "PAID" } });
  assert.equal(r.next?.key, "RESOLVE_PAID"); assert.equal(r.next?.place, "ORDER_CANCEL");
  r = S({ ...confirmed, cancelledAt: day(9), cancelOpen: { kind: "SHIPMENT", ref: { id: "s1", code: "SHP-9" } } });
  assert.equal(nextText(r.next!, false), "Settle shipment SHP-9");
  r = S({ ...received, cancelledAt: day(9), cancelOpen: { kind: "GOODS" } });
  assert.equal(r.status, "CANCELLED"); assert.equal(r.next?.key, "RESOLVE_GOODS");
  assert.equal(isOpen(r), true, "still something to settle: it stays in «Abiertas»");
  r = S({ ...received, cancelledAt: day(9), cancelOpen: null });
  assert.equal(isOpen(r), false, "nothing left to settle: it leaves «Abiertas»");
});

test("a cancelled order shows no payment alert, even with a payment stopped or late", () => {
  const r = S({ ...confirmed, cancelledAt: day(9), milestones: [{ ...advance, stopped: true }, { ...balance, dueBy: day(3) }] });
  assert.equal(r.alert, null); assert.equal(r.next, null);
});

test("a stock purchase ends in the warehouse", () => {
  const r = S({ ...received, stock: true });
  assert.equal(r.status, "IN_WAREHOUSE"); assert.equal(r.next, null); assert.equal(isOpen(r), true);
});

test("a stopped or overdue payment is an alert, whatever the goods are doing", () => {
  let r = S({ ...received, milestones: [{ ...balance, stopped: true }] });
  assert.equal(r.status, "IN_WAREHOUSE"); assert.deepEqual(r.alert, { kind: "STOPPED", label: "Saldo 50 %" });
  r = S({ ...received, milestones: [{ ...advance, paid: true }, balance], now: day(11) });
  assert.deepEqual(r.alert, { kind: "LATE", label: "Saldo 50 %" });
  r = S({ ...received, milestones: [{ ...balance, paid: true }] });
  assert.equal(r.alert, null);
  r = S({ ...received, milestones: [{ ...balance, stopped: true }], closedAt: day(16) });
  assert.equal(r.alert, null, "closed: nothing to chase");
});

test("counts follow the order of the list", () => {
  const n = countByStatus([{ status: "SENT" }, { status: "SENT" }, { status: "CLOSED" }]);
  assert.deepEqual(Object.keys(n), [...STATUSES]); assert.equal(n.SENT, 2); assert.equal(n.CLOSED, 1); assert.equal(n.DRAFT, 0);
});

test("search: any words, any order, accents and case ignored", () => {
  const hay = ["SPO-2612-0004", "J-2612-0010", "Phoenix Packaging", "Leybold Bogotá", "OC-4471"];
  assert.equal(matchesSearch("", hay), true);
  assert.equal(matchesSearch("phoenix", hay), true);
  assert.equal(matchesSearch("bogota leybold", hay), true);
  assert.equal(matchesSearch("spo-2612-0004", hay), true);
  assert.equal(matchesSearch("phoenix dhl", hay), false);
});

test("an order's products: by code, else by description, else all of them", () => {
  const items = [{ id: "a", code: "SEAL-01", description: "Sello" }, { id: "b", code: "BRG-6205", description: "Rodamiento 6205" }, { id: "c", code: null, description: "Filtro de aceite" }];
  assert.deepEqual(itemsOfOrder([{ code: "seal-01 ", description: "otro texto" }], items).map((x) => x.id), ["a"]);
  assert.deepEqual(itemsOfOrder([{ code: null, description: "filtro de aceite" }], items).map((x) => x.id), ["c"]);
  assert.deepEqual(itemsOfOrder([{ code: "XYZ", description: "Nada" }], items).map((x) => x.id), ["a", "b", "c"]);
  assert.deepEqual(itemsOfOrder([], items).length, 3);
});

console.log(`${passed} passed${process.exitCode ? ", some FAILED" : ""}`);
