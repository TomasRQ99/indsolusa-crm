// Closing an order (src/lib/order-closing.ts) and the three confirmations of a Colombian invoice
// (src/lib/cash-rules.ts). Run: npm run test:closing
import assert from "node:assert/strict";
import { asksOutbound, closingOf, groupOf, purchasesFor, snapshotOf, type ClosingDelivery, type ClosingIn, type ClosingInvoice, type Purchase, type Step } from "../src/lib/order-closing";
import { awaitsAcceptance, confirmationOf, dianAcks, STEP_KINDS } from "../src/lib/cash-rules";

let passed = 0;
const test = (name: string, f: () => void) => { try { f(); passed++; } catch (e) { console.error(`FAIL ${name}\n  ${(e as Error).message}`); process.exitCode = 1; } };
const day = (n: number) => new Date(Date.UTC(2026, 11, n));
let tick = 0;
/** A step dated on day `n`, typed after every step made before it. */
const S = (kind: string, n: number, reason?: string): Step => ({ kind, at: day(n), createdAt: new Date(Date.UTC(2026, 11, 20, 0, 0, tick++)), reason });
const inv = (number: string, more: Partial<ClosingInvoice> = {}): ClosingInvoice => ({ id: `i-${number}`, number, issuedAt: day(10), dian: false, steps: [], ...more });
const del = (code: string, more: Partial<ClosingDelivery> = {}): ClosingDelivery => ({
  id: `d-${code}`, code, deliveredAt: day(12), receivedBy: "Juan Pérez", units: 2, invoice: inv(`F-${code}`), prepared: null,
  dispatch: { id: `o-${code}`, code: `DSP-${code}`, resourceKind: "VEHICLE", resourceName: null, tracking: null, dispatchedAt: day(11) }, direct: null, instructionAt: day(9), purchaseIds: [], ...more,
});
const carrier = (code: string, tracking: string | null, kind = "NATIONAL_CARRIER") => ({ id: `o-${code}`, code: `DSP-${code}`, resourceKind: kind, resourceName: "TCC", tracking, dispatchedAt: day(11) });
const buy = (code: string, more: Partial<Purchase> = {}): Purchase => ({ id: `p-${code}`, code, supplier: "Acme", local: false, tracks: [{ carrier: "DHL", number: "123" }], fill: { kind: "SPO", id: `p-${code}`, code }, ...more });
const IN = (more: Partial<ClosingIn> = {}): ClosingIn => ({ unitsWaived: false, items: [{ id: "a", label: "ABC", ordered: 2, delivered: 2 }], deliveries: [del("1")], openDispatches: [], purchases: [], otherInvoices: [], ...more });
const kinds = (c: ReturnType<typeof closingOf>) => c.gaps.map((g) => g.kind);

test("type of dispatch comes from the dispatch order", () => {
  assert.equal(groupOf("MESSENGER"), "OWN");
  assert.equal(groupOf("VEHICLE"), "OWN");
  assert.equal(groupOf("NATIONAL_CARRIER"), "CARRIER");
  assert.equal(groupOf("CARRIER_GATEWAY"), "CARRIER");
  assert.equal(groupOf("CUSTOMER_PICKUP"), "PICKUP");
  assert.equal(groupOf("DIRECT_SHIP"), "DIRECT");
  assert.equal(groupOf(null), "NONE");
  assert.equal(groupOf(null, true), "DIRECT");
  assert.equal(groupOf("SOMETHING_NEW"), "NONE");
});
test("an outbound number is asked only when someone else carries it", () => {
  assert.equal(asksOutbound("OWN"), false);
  assert.equal(asksOutbound("PICKUP"), false);
  assert.equal(asksOutbound("NONE"), false);
  assert.equal(asksOutbound("CARRIER"), true);
  assert.equal(asksOutbound("DIRECT"), true);
});
test("complete order by a carrier: nothing is missing and nothing is typed", () => {
  const c = closingOf(IN({ deliveries: [del("1", { dispatch: carrier("1", "TCC-99"), purchaseIds: ["p-SPO1"] })], purchases: [buy("SPO1")] }));
  assert.deepEqual(c.gaps, []);
  assert.equal(c.canClose, true);
  assert.equal(c.rows[0].group, "CARRIER");
  assert.equal(c.rows[0].outbound.number, "TCC-99");
  assert.equal(c.rows[0].carrier, "TCC");
  assert.equal(+c.closingDate!, +day(12));
});
test("our own logistics and customer pickup never ask for an outbound number", () => {
  for (const kind of ["MESSENGER", "VEHICLE", "CUSTOMER_PICKUP"]) {
    const c = closingOf(IN({ deliveries: [del("1", { dispatch: carrier("1", null, kind) })] }));
    assert.deepEqual(kinds(c), [], kind);
    assert.equal(c.rows[0].outbound.asked, false, kind);
  }
});
test("a carrier with no number: asked, on the dispatch order, and it does not stop the closing", () => {
  const c = closingOf(IN({ deliveries: [del("1", { dispatch: carrier("1", "  ") })] }));
  assert.deepEqual(kinds(c), ["OUT_TRACKING"]);
  assert.deepEqual(c.gaps[0].target, { kind: "DISPATCH", id: "o-1", code: "DSP-1" });
  assert.equal(c.gaps[0].hard, false);
  assert.equal(c.canClose, true);
  assert.equal(c.soft.length, 1);
});
test("a local purchase never asks for an inbound number; an import does", () => {
  const local = closingOf(IN({ deliveries: [del("1", { purchaseIds: ["p-SPO1"] })], purchases: [buy("SPO1", { local: true, tracks: [] })] }));
  assert.deepEqual(kinds(local), []);
  const imp = closingOf(IN({ deliveries: [del("1", { purchaseIds: ["p-SPO1"] })], purchases: [buy("SPO1", { tracks: [], fill: { kind: "SHIPMENT", id: "s1", code: "SHP-1" } })] }));
  assert.deepEqual(kinds(imp), ["IN_TRACKING"]);
  assert.deepEqual(imp.gaps[0].target, { kind: "SHIPMENT", id: "s1", code: "SHP-1" });
  assert.equal(imp.gaps[0].ref, "SPO1");
});
test("sold from stock: no purchase, no inbound number", () => {
  const c = closingOf(IN());
  assert.equal(c.rows[0].inbound.state, "NONE");
  assert.deepEqual(kinds(c), []);
});
test("one purchase behind two deliveries is asked once", () => {
  const p = buy("SPO1", { tracks: [] });
  const c = closingOf(IN({ deliveries: [del("1", { purchaseIds: [p.id] }), del("2", { purchaseIds: [p.id], deliveredAt: day(15) })], purchases: [p] }));
  assert.deepEqual(kinds(c), ["IN_TRACKING"]);
  assert.equal(c.rows[0].gaps.length, 1);
  assert.equal(c.rows[1].gaps.length, 0);
  assert.equal(+c.closingDate!, +day(15));
});
test("direct from the supplier: its number is the outbound one and no inbound is asked", () => {
  const direct = { id: "s1", code: "SHP-1", carrier: "FedEx", tracking: "FX-1", leftAt: day(8) };
  const ok = closingOf(IN({ deliveries: [del("1", { dispatch: null, direct, purchaseIds: ["p-SPO1"] })], purchases: [buy("SPO1", { tracks: [] })] }));
  assert.equal(ok.rows[0].group, "DIRECT");
  assert.equal(ok.rows[0].inbound.state, "DIRECT");
  assert.equal(ok.rows[0].outbound.number, "FX-1");
  assert.equal(+ok.rows[0].dispatchedAt!, +day(8));
  assert.deepEqual(kinds(ok), []);
  const no = closingOf(IN({ deliveries: [del("1", { dispatch: null, direct: { ...direct, tracking: null } })] }));
  assert.deepEqual(kinds(no), ["OUT_TRACKING"]);
  assert.deepEqual(no.gaps[0].target, { kind: "SHIPMENT", id: "s1", code: "SHP-1" });
});
test("a delivery typed without a dispatch order: no type on record, no outbound number asked", () => {
  const c = closingOf(IN({ deliveries: [del("1", { dispatch: null, instructionAt: null })] }));
  assert.equal(c.rows[0].group, "NONE");
  assert.equal(c.rows[0].dispatchedAt, null);
  assert.deepEqual(kinds(c), []);
  const noName = closingOf(IN({ deliveries: [del("1", { dispatch: null, receivedBy: " " })] }));
  assert.deepEqual(kinds(noName), ["RECEIVER"]);
  assert.equal(noName.canClose, true);
});
test("nothing delivered yet: it cannot close", () => {
  const c = closingOf(IN({ deliveries: [], items: [{ id: "a", label: "ABC", ordered: 2, delivered: 0 }] }));
  assert.deepEqual(kinds(c), ["NO_DELIVERY"]);
  assert.equal(c.canClose, false);
  assert.equal(c.closingDate, null);
});
test("two partial deliveries: it cannot close until both are complete, and it says which one", () => {
  const items = [{ id: "a", label: "ABC", ordered: 5, delivered: 2 }, { id: "b", label: "XYZ", ordered: 1, delivered: 1 }];
  const one = closingOf(IN({ items, openDispatches: [{ id: "o2", code: "DSP-2", dispatchedAt: day(13) }] }));
  assert.deepEqual(kinds(one), ["UNITS"]);
  assert.deepEqual(one.gaps[0].pending, [{ label: "ABC", qty: 3 }]);
  assert.deepEqual(one.gaps[0].orders, [{ id: "o2", code: "DSP-2", dispatched: true }]);
  assert.equal(one.canClose, false);
  // The second one arrives but has no invoice yet.
  const items2 = [{ id: "a", label: "ABC", ordered: 5, delivered: 5 }, { id: "b", label: "XYZ", ordered: 1, delivered: 1 }];
  const two = closingOf(IN({ items: items2, deliveries: [del("1"), del("2", { invoice: null, prepared: { number: "FE-77", date: day(13) } })] }));
  assert.deepEqual(kinds(two), ["INVOICE"]);
  assert.equal(two.gaps[0].ref, "2");
  assert.equal(two.gaps[0].note, "FE-77");
  assert.equal(two.rows[0].gaps.length, 0);
  assert.equal(two.rows[1].gaps.length, 1);
  assert.equal(two.canClose, false);
  const done = closingOf(IN({ items: items2, deliveries: [del("1"), del("2", { deliveredAt: day(14) })] }));
  assert.equal(done.canClose, true);
  assert.deepEqual(done.gaps, []);
});
test("\"no longer relevant\": what is left is not waited for", () => {
  const c = closingOf(IN({ unitsWaived: true, items: [{ id: "a", label: "ABC", ordered: 5, delivered: 2 }] }));
  assert.deepEqual(kinds(c), []);
});

test("the three confirmations, each with its date", () => {
  const a = dianAcks([S("SUBMITTED", 10), S("RECEIVED", 11), S("GOODS_RECEIVED", 12), S("ACCEPTED", 14)]);
  assert.equal(a.complete, true);
  assert.equal(+a.dates.RECEIVED!, +day(11));
  assert.equal(+a.dates.GOODS_RECEIVED!, +day(12));
  assert.equal(+a.dates.ACCEPTED!, +day(14));
  assert.deepEqual(dianAcks([]).missing, ["RECEIVED", "GOODS_RECEIVED", "ACCEPTED"]);
  assert.deepEqual(dianAcks([S("RECEIVED", 11)]).missing, ["GOODS_RECEIVED", "ACCEPTED"]);
  assert.equal(+dianAcks([S("APPROVED_FOR_PAYMENT", 15)]).dates.ACCEPTED!, +day(15), "approved for payment is an acceptance");
});
test("a rejection wipes the confirmations until the invoice is submitted again", () => {
  const r = dianAcks([S("RECEIVED", 11), S("GOODS_RECEIVED", 12), S("REJECTED", 13, "precio")]);
  assert.equal(r.rejected?.reason, "precio");
  assert.equal(r.complete, false);
  assert.equal(r.missing.length, 3);
  const still = dianAcks([S("REJECTED", 13, "precio"), S("ACCEPTED", 14)]);
  assert.ok(still.rejected, "an acceptance typed without submitting again does not lift the rejection");
  const again = dianAcks([S("REJECTED", 13, "precio"), S("SUBMITTED", 14), S("RECEIVED", 15), S("GOODS_RECEIVED", 15), S("ACCEPTED", 16)]);
  assert.equal(again.rejected, null);
  assert.equal(again.complete, true);
});
test("typed twice, the last one typed is the date: that is how a wrong date is corrected", () => {
  const a = dianAcks([S("RECEIVED", 14), S("RECEIVED", 11)]);
  assert.equal(+a.dates.RECEIVED!, +day(11));
});
test("Colombian invoice: the confirmations missing are asked one by one and can be left with a reason", () => {
  const d = del("1", { invoice: inv("FE-1", { dian: true, steps: [S("RECEIVED", 11)] }) });
  const c = closingOf(IN({ deliveries: [d] }));
  assert.deepEqual(c.gaps.map((g) => g.ack), ["GOODS_RECEIVED", "ACCEPTED"]);
  assert.equal(c.canClose, true);
  assert.equal(c.soft.length, 2);
  assert.equal(c.rows[0].acks?.complete, false);
  const us = closingOf(IN({ deliveries: [del("1")] }));
  assert.equal(us.rows[0].acks, null, "the US company has no DIAN confirmations");
});
test("a rejected invoice stops the closing", () => {
  const d = del("1", { invoice: inv("FE-1", { dian: true, steps: [S("REJECTED", 13, "NIT errado")] }) });
  const c = closingOf(IN({ deliveries: [d] }));
  assert.deepEqual(kinds(c), ["REJECTED"]);
  assert.equal(c.gaps[0].note, "NIT errado");
  assert.equal(c.canClose, false);
});
test("an invoice tied to no delivery also shows its confirmations", () => {
  const c = closingOf(IN({ otherInvoices: [inv("FE-9", { dian: true })] }));
  assert.equal(c.others.length, 1);
  assert.equal(c.others[0].gaps.length, 3);
  assert.equal(c.canClose, true);
});
test("the summary kept with the closing", () => {
  const d = del("1", { dispatch: carrier("1", "TCC-99"), purchaseIds: ["p-SPO1"], invoice: inv("FE-1", { dian: true, steps: [S("RECEIVED", 11), S("GOODS_RECEIVED", 12), S("ACCEPTED", 14)] }) });
  const snap = snapshotOf(closingOf(IN({ deliveries: [d], purchases: [buy("SPO1")] })));
  assert.deepEqual(snap, [{
    delivery: "1", units: 2, deliveredAt: "2026-12-12", receivedBy: "Juan Pérez", invoice: "FE-1", invoiceDate: "2026-12-10", dispatchType: "CARRIER", dispatch: "DSP-1", carrier: "TCC",
    instructionAt: "2026-12-09", dispatchedAt: "2026-12-11", outbound: "TCC-99", inbound: ["123"], acks: { received: "2026-12-11", goods: "2026-12-12", accepted: "2026-12-14" },
  }]);
});
test("which purchases are behind a delivery", () => {
  const ps = [{ id: "p1", lines: [{ code: "ABC-1", description: "Motor" }] }, { id: "p2", lines: [{ code: null, description: "Sello" }] }, { id: "p3", lines: [] }];
  assert.deepEqual(purchasesFor([{ code: "abc-1 ", description: "Motor 5HP" }], ps), ["p1", "p3"]);
  assert.deepEqual(purchasesFor([{ code: null, description: "sello" }], ps), ["p2", "p3"]);
  assert.deepEqual(purchasesFor([{ code: "ZZZ", description: "Otra cosa" }], ps.slice(0, 2)), ["p1", "p2"], "nothing matches: all of them");
  assert.deepEqual(purchasesFor([{ code: null, description: "x" }], []), []);
});

test("collections: \"goods received\" sits between received and accepted, and nothing else moves", () => {
  assert.ok((STEP_KINDS as readonly string[]).includes("GOODS_RECEIVED"));
  assert.equal(confirmationOf([S("SUBMITTED", 10), S("RECEIVED", 11), S("GOODS_RECEIVED", 12)]).stage, "GOODS_RECEIVED");
  assert.equal(confirmationOf([S("SUBMITTED", 10), S("RECEIVED", 11), S("GOODS_RECEIVED", 12)]).confirmed, false);
  assert.equal(confirmationOf([S("GOODS_RECEIVED", 12), S("RECEIVED", 13)]).stage, "GOODS_RECEIVED", "a later \"received\" never undoes it");
  assert.equal(confirmationOf([S("GOODS_RECEIVED", 12), S("ACCEPTED", 13)]).stage, "ACCEPTED");
  assert.equal(confirmationOf([S("ACCEPTED", 12), S("GOODS_RECEIVED", 13)]).stage, "ACCEPTED", "a later \"goods received\" never undoes an acceptance");
  assert.equal(confirmationOf([S("ACCEPTED", 12), S("GOODS_RECEIVED", 13)]).confirmed, true);
  assert.equal(confirmationOf([S("REJECTED", 12, "x"), S("GOODS_RECEIVED", 13)]).stage, "REJECTED");
  assert.equal(confirmationOf([S("SUBMITTED", 10), S("RECEIVED", 11)]).stage, "RECEIVED");
  assert.equal(confirmationOf([S("SUBMITTED", 10), S("ACCEPTED", 11), S("APPROVED_FOR_PAYMENT", 12)]).stage, "APPROVED_FOR_PAYMENT");
  assert.equal(confirmationOf([]).stage, "ISSUED");
  for (const s of ["SUBMITTED", "RECEIVED", "GOODS_RECEIVED"] as const) assert.equal(awaitsAcceptance(s), true, s);
  for (const s of ["ISSUED", "ACCEPTED", "REJECTED", "APPROVED_FOR_PAYMENT"] as const) assert.equal(awaitsAcceptance(s), false, s);
});

console.log(`${passed} passed${process.exitCode ? ", some FAILED" : ""}`);
