// «Cancelar orden»: what a cancelled supplier order leaves to settle (src/lib/order-cancel.ts). Run: npm run test:cancel
import assert from "node:assert/strict";
import { CANCEL_REASON, CANCEL_REASONS, HOW, cancelItems, checkCancel, checkSettle, firstOpen, goodsMove, impactSig, openItems, type CancelIn } from "../src/lib/order-cancel";

let passed = 0;
const test = (name: string, f: () => void) => { try { f(); passed++; } catch (e) { console.error(`FAIL ${name}\n  ${(e as Error).message}`); process.exitCode = 1; } };
const NONE: CancelIn = { payments: [], shipments: [], unitsReceived: 0 };
const pay = (id: string, amount: number, state: CancelIn["payments"][number]["state"]) => ({ id, label: `Hito ${id}`, amount, state });
const by = { at: "2026-12-21T15:00:00.000Z", byName: "ZZ Fina Finanzas", note: null };

test("every reason has words in both languages", () => {
  for (const r of CANCEL_REASONS) { assert.ok(CANCEL_REASON[r].es && CANCEL_REASON[r].en, r); }
  for (const k of Object.keys(HOW) as (keyof typeof HOW)[]) for (const h of HOW[k]) assert.ok(h.es && h.en, `${k}.${h.key}`);
});

test("an order with nothing paid, shipped or received leaves nothing to settle", () => {
  const items = cancelItems(NONE);
  assert.deepEqual(items, []); assert.equal(firstOpen(items), null);
});

test("a payment confirmed by the bank is money to recover: refund or credit", () => {
  const items = cancelItems({ ...NONE, payments: [pay("a", 180, "DONE"), pay("b", 420, "APPROVE")] });
  const paid = items.find((i) => i.kind === "PAID")!;
  assert.equal(paid.amount, 180); assert.equal(paid.open, true); assert.equal(paid.settle, true);
  assert.deepEqual(HOW.PAID.map((h) => h.key), ["REFUND", "CREDIT", "OTHER"]);
});

test("approved or sent to the bank is not paid", () => {
  const items = cancelItems({ ...NONE, payments: [pay("a", 100, "EXECUTE"), pay("b", 50, "SENT")] });
  assert.equal(items.find((i) => i.kind === "PAID"), undefined);
});

test("requests not sent are only shown: they stop, nothing to settle", () => {
  const items = cancelItems({ ...NONE, payments: [pay("a", 100, "VERIFY"), pay("b", 50, "APPROVE"), pay("c", 25, "EXECUTE")] });
  const st = items.find((i) => i.kind === "STOPPED")!;
  assert.equal(st.amount, 175); assert.equal(st.pays!.length, 3); assert.equal(st.open, false); assert.equal(st.settle, false);
  assert.equal(firstOpen(items), null);
});

test("a transfer sent and not confirmed waits for Treasury, not for a note on the order", () => {
  const items = cancelItems({ ...NONE, payments: [pay("a", 100, "UNCERTAIN")] });
  const b = items.find((i) => i.kind === "BANK")!;
  assert.equal(b.open, true); assert.equal(b.settle, false); assert.equal(b.ref!.id, "a");
  assert.equal(checkSettle(b, "OTHER", "x"), "resolver-cual");
});

test("the bank's answer comes first, then the money, the shipment and the stock", () => {
  const items = cancelItems({ payments: [pay("a", 100, "DONE"), pay("b", 20, "SENT")], shipments: [{ id: "s", code: "SHP-1", open: true }], unitsReceived: 2 });
  assert.equal(firstOpen(items)!.kind, "BANK");
  assert.equal(firstOpen(items.filter((i) => i.kind !== "BANK"))!.kind, "PAID");
  assert.equal(firstOpen(items.filter((i) => i.kind === "SHIPMENT" || i.kind === "GOODS"))!.kind, "SHIPMENT");
  assert.equal(openItems(items).length, 4);
});

test("a shipment already received is not listed; one on its way is", () => {
  const items = cancelItems({ ...NONE, shipments: [{ id: "s1", code: "SHP-1", open: false }, { id: "s2", code: "SHP-2", open: true }] });
  assert.deepEqual(items.map((i) => i.key), ["SHIP:s2"]); assert.equal(items[0].ref!.code, "SHP-2");
  assert.equal(items[0].delivered, false, "on its way");
  const done = cancelItems({ ...NONE, shipments: [{ id: "s3", code: "SHP-3", open: true, delivered: true, toCustomer: true }] });
  assert.equal(done[0].delivered, true, "the carrier delivered it, still to settle"); assert.equal(done[0].toCustomer, true); assert.equal(done[0].open, true);
});

test("a decision about the goods says what happens to the units in the warehouse; nothing else moves", () => {
  assert.deepEqual(goodsMove("STOCK"), { from: ["COMMITTED"], to: "AVAILABLE" });
  assert.deepEqual(goodsMove("RETURN"), { from: ["COMMITTED", "AVAILABLE"], to: "RETURN_PENDING" });
  assert.equal(goodsMove("OTHER"), null);
  assert.equal(goodsMove("REFUND"), null, "money is never a stock move");
});

test("settled items stop being open, with who and how", () => {
  const items = cancelItems({ payments: [pay("a", 180, "DONE")], shipments: [{ id: "s", code: "SHP-1", open: true }], unitsReceived: 3 }, {
    PAID: { ...by, how: "CREDIT", amount: 180 }, "SHIP:s": { ...by, how: "RETURNED" }, GOODS: { ...by, how: "STOCK", units: 3 },
  });
  assert.equal(openItems(items).length, 0);
  assert.equal(items.find((i) => i.kind === "PAID")!.resolution!.how, "CREDIT");
});

test("more money confirmed after it was settled opens it again", () => {
  const items = cancelItems({ ...NONE, payments: [pay("a", 180, "DONE"), pay("b", 20, "DONE")] }, { PAID: { ...by, how: "REFUND", amount: 180 } });
  const p = items.find((i) => i.kind === "PAID")!;
  assert.equal(p.amount, 200); assert.equal(p.open, true); assert.equal(p.resolution, null);
});

test("more units received after the stock was settled opens it again", () => {
  const items = cancelItems({ ...NONE, unitsReceived: 5 }, { GOODS: { ...by, how: "STOCK", units: 3 } });
  assert.equal(items[0].open, true);
});

test("cents add up without float noise", () => {
  const items = cancelItems({ ...NONE, payments: [pay("a", 0.1, "DONE"), pay("b", 0.2, "DONE")] });
  assert.equal(items[0].amount, 0.3);
});

test("cancelling needs a released order that is not closed, and a reason", () => {
  const ok = { released: true, cancelled: false, closed: false, reason: "NO_STOCK", note: null };
  assert.equal(checkCancel(ok), null);
  assert.equal(checkCancel({ ...ok, released: false }), "cancelar-borrador");
  assert.equal(checkCancel({ ...ok, cancelled: true }), "cancelar-ya");
  assert.equal(checkCancel({ ...ok, closed: true }), "cancelar-cerrada");
  assert.equal(checkCancel({ ...ok, reason: null }), "cancelar-motivo");
  assert.equal(checkCancel({ ...ok, reason: "WHATEVER" }), "cancelar-motivo");
  assert.equal(checkCancel({ ...ok, reason: "OTHER" }), "cancelar-nota");
  assert.equal(checkCancel({ ...ok, reason: "OTHER", note: "El cliente cambió el modelo" }), null);
});

test("settling needs a known way, and a note when it is another one", () => {
  const [paid] = cancelItems({ ...NONE, payments: [pay("a", 10, "DONE")] });
  assert.equal(checkSettle(paid, null, null), "resolver-como");
  assert.equal(checkSettle(paid, "STOCK", null), "resolver-como");
  assert.equal(checkSettle(paid, "OTHER", null), "resolver-nota");
  assert.equal(checkSettle(paid, "REFUND", null), null);
  assert.equal(checkSettle(undefined, "REFUND", null), "resolver-cual");
  const [done] = cancelItems({ ...NONE, payments: [pay("a", 10, "DONE")] }, { PAID: { ...by, how: "REFUND", amount: 10 } });
  assert.equal(checkSettle(done, "CREDIT", null), "resolver-hecho");
});

test("what was seen before confirming changes when a payment or the goods change", () => {
  const a = impactSig(cancelItems({ ...NONE, payments: [pay("a", 10, "SENT")] }));
  const b = impactSig(cancelItems({ ...NONE, payments: [pay("a", 10, "DONE")] }));
  const c = impactSig(cancelItems({ ...NONE, payments: [pay("a", 10, "SENT")], unitsReceived: 1 }));
  assert.notEqual(a, b); assert.notEqual(a, c);
  assert.equal(impactSig(cancelItems(NONE)), "");
});

console.log(`${passed} passed`);
