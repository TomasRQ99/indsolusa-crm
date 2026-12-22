// Several mailboxes (cierre de órdenes, part 5): who opens which mailbox, the list of several together, a failing one
// that never hides the others, and the reply from the mailbox that received the email (src/lib/mailbox.ts).
// Uses the local database of .env (people it creates are removed at the end) and a stand-in Microsoft server.
// Run: npm run test:mailbox
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";

process.loadEnvFile?.(".env");
const KEEP = Object.fromEntries(["GRAPH_TENANT_ID", "GRAPH_CLIENT_ID", "GRAPH_CLIENT_SECRET", "MAIL_FROM", "GRAPH_API_BASE", "GRAPH_TEST_TOKEN", "MAIL_DRY_RUN", "MAILBOX2_ADDRESS", "MAILBOX2_IMAP_HOST", "MAILBOX2_PASSWORD", "MAILBOX2_OWNER", "MAILBOX3_ADDRESS", "MAILBOX3_IMAP_HOST", "MAILBOX3_PASSWORD", "MAILBOX3_OWNER", "MAILBOX3_IMAP_PORT"].map((k) => [k, process.env[k]]));
for (const k of Object.keys(KEEP)) delete process.env[k];

const { db } = await import("../src/lib/db");
const { parseBox, boxKey, replySubject, myBoxes, openBox, readMany, readOne, replyFrom, MailboxError } = await import("../src/lib/mailbox");
const { imapBox, imapBoxes, imapAllowed, isOutsideNumber } = await import("../src/lib/mailbox-imap");

let passed = 0;
const test = async (name: string, f: () => unknown) => { try { await f(); passed++; } catch (e) { console.error(`FAIL ${name}\n  ${(e as Error).stack}`); process.exitCode = 1; } };
const code = async (p: Promise<unknown>) => { try { await p; return "none"; } catch (e) { return e instanceof MailboxError ? e.code : String(e); } };

// ---- stand-in Microsoft Graph ----
const posts: { box: string; id: string; comment: string }[] = [];
let failPost = false;
const msgs = (box: string) => [0, 1, 2].map((k) => ({ id: `${box}~${k}`, subject: `Hola de ${box} ${k}`, from: { emailAddress: { name: "Cliente", address: "cliente@fuera.test" } }, replyTo: k === 1 ? [{ emailAddress: { address: "respuestas@fuera.test" } }] : [], toRecipients: [{ emailAddress: { address: box } }], receivedDateTime: new Date(Date.UTC(2026, 11, 20, 10 + k * 2 + (box.startsWith("ventas") ? 1 : 0))).toISOString(), bodyPreview: "texto", body: { content: `Cuerpo ${k}` } }));
const srv = http.createServer((req, res) => {
  const u = new URL(req.url ?? "/", "http://x");
  const m = /^\/v1\.0\/users\/([^/]+)\/(mailFolders\/(inbox|sentitems)\/messages|messages\/([^/]+)(\/reply)?)$/.exec(u.pathname);
  if (req.headers.authorization !== "Bearer prueba") { res.writeHead(401).end(); return; }
  if (!m) { res.writeHead(404).end(); return; }
  const box = decodeURIComponent(m[1]);
  if (box.startsWith("falla")) { res.writeHead(500).end(); return; }
  if (box.startsWith("noexiste")) { res.writeHead(404).end(); return; }
  if (box.startsWith("bloqueado")) { res.writeHead(403).end(); return; }
  if (m[5] && failPost) { res.writeHead(500).end(); return; }
  if (m[5]) { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { posts.push({ box, id: decodeURIComponent(m[4]), comment: JSON.parse(b).comment }); res.writeHead(202).end(); }); return; }
  res.writeHead(200, { "Content-Type": "application/json" });
  if (m[4]) { const id = decodeURIComponent(m[4]); const hit = msgs(box).find((x) => x.id === id); if (!hit) { res.writeHead(404); res.end(); return; } res.end(JSON.stringify(hit)); return; }
  res.end(JSON.stringify({ value: msgs(box).reverse() }));
});
await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

const stamp = Date.now().toString(36);
const started = new Date();
const A = await db.user.create({ data: { email: `zz-mbx-a-${stamp}@prueba.test`, name: "ZZ Ana Buzón", passwordHash: "x" } });
const B = await db.user.create({ data: { email: `zz-mbx-b-${stamp}@prueba.test`, name: "ZZ Beto Buzón", passwordHash: "x" } });
const team = await db.teamMailbox.create({ data: { address: `ventas-${stamp}@prueba.test`, label: "Ventas ZZ", addedById: A.id, addedByName: "test" } });
const bad = await db.teamMailbox.create({ data: { address: `falla-${stamp}@prueba.test`, label: "Falla ZZ", addedById: A.id, addedByName: "test" } });
await db.teamMailboxAccess.create({ data: { mailboxId: team.id, userId: A.id, grantedByName: "test" } });
await db.teamMailboxAccess.create({ data: { mailboxId: bad.id, userId: A.id, grantedByName: "test" } });
const a = { id: A.id, email: A.email, name: A.name }, b = { id: B.id, email: B.email, name: B.name };

try {
  await test("keys: only known shapes; the old «externo» is the outside mailbox 2; nothing else becomes an address", () => {
    assert.equal(parseBox("mio"), "mio"); assert.equal(parseBox("empresa"), "empresa"); assert.equal(parseBox("externo"), "x2");
    assert.equal(parseBox("x9"), "x9"); assert.equal(parseBox("x1"), null); assert.equal(parseBox("x10"), null);
    assert.equal(parseBox(`t:${team.id}`), `t:${team.id}`); assert.equal(parseBox("t:a"), null);
    assert.equal(parseBox("otro@empresa.com"), null); assert.equal(parseBox(["mio"]), null); assert.equal(boxKey("basura"), "mio");
    assert.ok(isOutsideNumber(2) && isOutsideNumber(9) && !isOutsideNumber(1) && !isOutsideNumber(10));
  });

  await test("reply subject: Re: once", () => {
    assert.equal(replySubject("Cotización"), "Re: Cotización"); assert.equal(replySubject("RE: Cotización"), "RE: Cotización"); assert.equal(replySubject("RV: Pedido"), "Re: RV: Pedido");
  });

  await test("outside mailboxes: each number reads its own Render names and opens only for its owner", () => {
    process.env.MAILBOX3_ADDRESS = "web@otro.test"; process.env.MAILBOX3_IMAP_HOST = "127.0.0.1"; process.env.MAILBOX3_PASSWORD = "x"; process.env.MAILBOX3_OWNER = A.email.toUpperCase(); process.env.MAILBOX3_IMAP_PORT = "1";
    process.env.MAILBOX2_ADDRESS = "solo@otro.test";
    assert.equal(imapBox(3).address, "web@otro.test"); assert.equal(imapBox(3).ready, true); assert.equal(imapBox(2).ready, false);
    assert.deepEqual(imapBox(2).missing, ["MAILBOX2_IMAP_HOST", "MAILBOX2_PASSWORD"]);
    assert.deepEqual(imapBoxes().map((x) => x.n), [2, 3]);
    assert.equal(imapAllowed(a, 3), true); assert.equal(imapAllowed(b, 3), false);
    assert.equal(imapAllowed(a, 2), false, "mailbox 2 has no owner but its own address");
  });

  await test("without Microsoft set up: own mailbox only, and reading says NOT_CONFIGURED without breaking", async () => {
    const boxes = await myBoxes(b);
    assert.deepEqual(boxes.map((x) => x.key), ["mio"]);
    const r = await readMany(["mio"], "in", b);
    assert.equal(r.rows.length, 0); assert.deepEqual(r.failed.map((f) => f.code), ["NOT_CONFIGURED"]);
  });

  Object.assign(process.env, { GRAPH_TENANT_ID: "t", GRAPH_CLIENT_ID: "c", GRAPH_CLIENT_SECRET: "s", MAIL_FROM: `empresa-${stamp}@prueba.test`, GRAPH_API_BASE: base, GRAPH_TEST_TOKEN: "prueba", MAIL_DRY_RUN: "1" });

  await test("who opens what: A sees own, company, the two team mailboxes shared with A and outside mailbox 3; B only own and company", async () => {
    assert.deepEqual((await myBoxes(a)).map((x) => x.key), ["mio", "empresa", `t:${bad.id}`, `t:${team.id}`, "x3"]);
    assert.deepEqual((await myBoxes(b)).map((x) => x.key), ["mio", "empresa"]);
    assert.equal(await code(openBox(`t:${team.id}`, b)), "NO_ACCESS");
    assert.equal(await code(openBox("x3", b)), "X_OWNER");
    assert.equal(await code(readOne(`t:${team.id}`, "in", `ventas-${stamp}@prueba.test~0`, b)), "NO_ACCESS");
    assert.equal(await code(replyFrom(`t:${team.id}`, `ventas-${stamp}@prueba.test~0`, "hola", b, `mbx:t-${stamp}-x`)), "NO_ACCESS");
  });

  await test("several together: newest first, each labelled; the failing ones are named and the others still show", async () => {
    const r = await readMany(["mio", `t:${team.id}`, `t:${bad.id}`, "x3", "empresa"], "in", a);
    assert.equal(r.rows.length, 9, "3 own + 3 team + 3 company");
    for (let k = 1; k < r.rows.length; k++) assert.ok(r.rows[k - 1].at >= r.rows[k].at, "newest first");
    assert.deepEqual([...new Set(r.rows.map((x) => x.box))].sort(), ["empresa", "mio", `t:${team.id}`].sort());
    assert.deepEqual(r.failed.map((f) => `${f.key}:${f.code}`).sort(), [`t:${bad.id}:OTHER`, "x3:OTHER"].sort());
  });

  await test("a mailbox someone else asks for by key is refused and named, never read", async () => {
    const r = await readMany(["mio", `t:${team.id}`, "x3"], "in", b);
    assert.deepEqual(r.rows.map((x) => x.box).filter((k) => k !== "mio"), []);
    assert.deepEqual(r.failed.map((f) => `${f.key}:${f.code}`), [`t:${team.id}:NO_ACCESS`, "x3:X_OWNER"]);
  });

  await test("a team mailbox that becomes someone's own login address closes for everybody else", async () => {
    const own = await db.teamMailbox.create({ data: { address: B.email, label: "Era de equipo", addedById: A.id, addedByName: "test" } });
    await db.teamMailboxAccess.create({ data: { mailboxId: own.id, userId: A.id, grantedByName: "test" } });
    try {
      assert.ok(!(await myBoxes(a)).some((x) => x.key === `t:${own.id}`));
      assert.equal(await code(openBox(`t:${own.id}`, a)), "NO_ACCESS");
    } finally { await db.teamMailbox.delete({ where: { id: own.id } }); }
  });

  await test("a removed team mailbox opens for nobody", async () => {
    await db.teamMailbox.update({ where: { id: bad.id }, data: { removedAt: new Date(), removedByName: "test" } });
    assert.ok(!(await myBoxes(a)).some((x) => x.key === `t:${bad.id}`));
    await db.teamMailbox.update({ where: { id: bad.id }, data: { removedAt: null, removedByName: null } });
  });

  await test("reply: goes out from the mailbox that received it, to its Reply-To, once per key", async () => {
    const id = `ventas-${stamp}@prueba.test~1`;
    const r1 = await replyFrom(`t:${team.id}`, id, "Gracias <b>\nSaludos", a, `mbx:t-${stamp}-1`);
    assert.deepEqual(r1, { status: "SENT", from: `ventas-${stamp}@prueba.test`, to: "respuestas@fuera.test" });
    assert.equal(posts.length, 1); assert.equal(posts[0].box, `ventas-${stamp}@prueba.test`); assert.equal(posts[0].id, id);
    assert.equal(posts[0].comment, "Gracias &lt;b&gt;<br>Saludos");
    const r2 = await replyFrom(`t:${team.id}`, id, "otra vez", a, `mbx:t-${stamp}-1`);
    assert.equal(r2.status, "DUPLICATE"); assert.equal(posts.length, 1, "the same key never sends twice");
    const rec = await db.mailboxReply.findUnique({ where: { idemKey: `mbx:t-${stamp}-1` } });
    assert.equal(rec?.status, "SENT"); assert.equal(rec?.fromAddr, `ventas-${stamp}@prueba.test`); assert.equal(rec?.sentByName, A.name);
    const r3 = await replyFrom("mio", `${A.email}~0`, "Listo", a, `mbx:t-${stamp}-2`);
    assert.equal(r3.from, A.email); assert.equal(r3.to, "cliente@fuera.test"); assert.equal(posts[1].box, A.email);
  });

  await test("reply that fails at Microsoft is recorded as failed and can be tried again with the same screen", async () => {
    const prior = posts.length;
    failPost = true;
    assert.equal(await code(replyFrom("mio", `${A.email}~2`, "x", a, `mbx:t-${stamp}-3`)), "OTHER");
    assert.equal((await db.mailboxReply.findUnique({ where: { idemKey: `mbx:t-${stamp}-3` } }))?.status, "FAILED");
    failPost = false;
    assert.equal((await replyFrom("mio", `${A.email}~2`, "x", a, `mbx:t-${stamp}-3`)).status, "SENT");
    assert.equal(posts.length, prior + 1);
  });
} finally {
  await db.mailboxReply.deleteMany({ where: { idemKey: { startsWith: `mbx:t-${stamp}` } } });
  await db.teamMailbox.deleteMany({ where: { id: { in: [team.id, bad.id] } } });
  await db.user.deleteMany({ where: { id: { in: [A.id, B.id] } } });
  // What this test wrote to the change history (local database only).
  await db.auditEvent.deleteMany({ where: { at: { gte: started }, model: { in: ["TeamMailbox", "TeamMailboxAccess", "MailboxReply", "User"] } } });
  await db.$disconnect();
  srv.close();
  for (const [k, v] of Object.entries(KEEP)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
}
console.log(`${passed} mailbox checks passed${process.exitCode ? " (some failed)" : ""}`);
