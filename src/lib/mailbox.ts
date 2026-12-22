// MI DÍA → Comunicación → Correos del buzón: read the emails of one or more of YOUR mailboxes together, newest first,
// each labelled with its mailbox; build a Need from one of them; answer a received one from the mailbox that got it.
// (Owner, 2026-11-25: "crear necesidades en base a correos enviados"; cierre de órdenes, part 5, 2026-12-22: several
// mailboxes, the reply goes out from the mailbox that received the email, one failing mailbox never hides the others,
// nobody opens another person's mailbox.)
//
// The rules of WHO opens WHAT live here and nowhere else. A mailbox is always named by a key, never by an address
// taken from the URL or a form:
//   mio      the email the person logs in with: opens for that person only, always.
//   empresa  the company's (MAIL_FROM), as before.
//   t:<id>   a team mailbox of the company's Microsoft 365 (e.g. ventas@). Gerencia adds it (only the address, never a
//            password) and names who opens it. It never opens if it is a SOLU person's own login address.
//   x2…x9    a mailbox outside Microsoft 365, set in Render (mailbox-imap.ts); opens for its owner only.
//
// Reading changes nothing: no email is moved, marked or stored. A reply is the only thing that goes out, and SOLU keeps
// who sent it, from which mailbox and to whom (MailboxReply), never the text.

import { Prisma } from "@prisma/client";
import { db } from "./db";
import { forgetGraphToken, graphAccessToken, mailConfig } from "./mail";
import { imapAllowed, imapBox, imapGet, imapList, ImapError, ownBoxSend, OUTSIDE_NUMBERS } from "./mailbox-imap";

export type Folder = "in" | "out";
export type BoxKey = "mio" | "empresa" | `t:${string}` | `x${number}`;
export type MailboxCode = "NOT_CONFIGURED" | "DENIED" | "NO_MAILBOX" | "OTHER" | "X_SETUP" | "X_AUTH" | "X_FOLDER" | "X_OWNER" | "NO_ACCESS" | "UNCERTAIN";
export class MailboxError extends Error {
  constructor(public code: MailboxCode, msg?: string) { super(msg ?? code); }
}

/** A key from the URL or a form; anything else is refused. "externo" (links made before 2026-12-22) is x2. */
export function parseBox(v: unknown): BoxKey | null {
  const s = typeof v === "string" ? v.trim() : "";
  if (s === "mio" || s === "empresa") return s;
  if (s === "externo") return "x2";
  if (/^x[2-9]$/.test(s)) return s as BoxKey;
  if (/^t:[A-Za-z0-9_-]{6,40}$/.test(s)) return s as BoxKey;
  return null;
}
export const boxKey = (v: unknown): BoxKey => parseBox(v) ?? "mio";

export type Box = { key: BoxKey; kind: "OWN" | "COMPANY" | "TEAM" | "OUTSIDE"; address: string; es: string; en: string; n?: number };
type Who = { id: string; email: string };
const lower = (s: string) => s.trim().toLowerCase();

/** SOLU people whose login email is one of these addresses (lower case → person id). */
export async function loginOwners(addresses: string[]) {
  if (!addresses.length) return new Map<string, { id: string; name: string }>();
  const rows = await db.user.findMany({ where: { OR: addresses.map((a) => ({ email: { equals: a.trim(), mode: "insensitive" as const } })) }, select: { id: true, email: true, name: true } });
  return new Map(rows.map((r) => [lower(r.email), { id: r.id, name: r.name }]));
}

/** Every mailbox this person may open, in the order the screen shows them. */
export async function myBoxes(user: Who): Promise<Box[]> {
  const out: Box[] = [{ key: "mio", kind: "OWN", address: user.email, es: "Mi buzón", en: "My mailbox" }];
  const from = mailConfig().from;
  if (from) out.push({ key: "empresa", kind: "COMPANY", address: from, es: "Buzón de la empresa", en: "Company mailbox" });
  const team = await db.teamMailboxAccess.findMany({ where: { userId: user.id, mailbox: { removedAt: null } }, orderBy: { mailbox: { label: "asc" } }, select: { mailbox: { select: { id: true, address: true, label: true } } } });
  const owners = await loginOwners(team.map((x) => x.mailbox.address));
  for (const { mailbox: t } of team) {
    // It became someone's own login address after Gerencia shared it: from then on only that person opens it.
    const o = owners.get(lower(t.address));
    if (o && o.id !== user.id) continue;
    out.push({ key: `t:${t.id}`, kind: "TEAM", address: t.address, es: t.label, en: t.label });
  }
  for (const n of OUTSIDE_NUMBERS) {
    if (!imapAllowed(user, n)) continue;
    const b = imapBox(n);
    out.push({ key: `x${n}`, kind: "OUTSIDE", address: b.address || `MAILBOX${n}`, es: b.address || "Mi otro buzón", en: b.address || "My other mailbox", n });
  }
  return out;
}

const refused = (key: BoxKey) => new MailboxError(key === "empresa" ? "NOT_CONFIGURED" : key.startsWith("x") ? "X_OWNER" : "NO_ACCESS");

/** The one mailbox behind a key, for this person, or why not. */
export async function openBox(key: BoxKey, user: Who): Promise<Box> {
  const hit = (await myBoxes(user)).find((b) => b.key === key);
  if (!hit) throw refused(key);
  return hit;
}

// ---------- reading ----------

export type MailRow = { id: string; subject: string; from: string; to: string; at: Date; preview: string };
/** `replyAddr`: where an answer goes (the email's Reply-To, else its sender). `messageId`/`references`: the thread, for
 *  answering from an outside mailbox. */
export type MailFull = MailRow & { body: string; replyAddr: string; messageId?: string | null; references?: string[] };
export type BoxRow = MailRow & { box: BoxKey };
export type BoxFailure = { key: BoxKey; box: Box | null; code: MailboxCode; detail: string };

const bare = (s: string) => (/<([^<>\s]+@[^<>\s]+)>/.exec(s)?.[1] ?? s).trim();
const fromImap = (e: unknown): never => {
  if (e instanceof ImapError) throw new MailboxError(e.code === "NOT_CONFIGURED" ? "X_SETUP" : e.code === "AUTH" ? "X_AUTH" : e.code === "NO_FOLDER" ? "X_FOLDER" : "OTHER", e.message);
  throw e;
};
/** Any error of a mailbox, as the reason the screen shows. */
export const failure = (key: BoxKey, box: Box | null, e: unknown): BoxFailure => {
  const code: MailboxCode = e instanceof MailboxError ? e.code : "OTHER";
  return { key, box, code, detail: e instanceof Error && e.message !== code ? e.message.slice(0, 160) : "" };
};

async function listFrom(b: Box, folder: Folder, top: number): Promise<MailRow[]> {
  if (b.kind === "OUTSIDE") { try { return await imapList(folder, top, b.n); } catch (e) { return fromImap(e); } }
  return listMail(b.address, folder, top);
}

/** The latest emails of one folder of one of this person's mailboxes. */
export async function readList(key: BoxKey, folder: Folder, user: Who, top = 30): Promise<MailRow[]> {
  return listFrom(await openBox(key, user), folder, top);
}

/** One email, with its text, of one of this person's mailboxes. */
export async function readOne(key: BoxKey, folder: Folder, id: string, user: Who): Promise<MailFull & { box: Box }> {
  const box = await openBox(key, user);
  if (box.kind === "OUTSIDE") {
    try { const m = await imapGet(folder, id, box.n); return { ...m, replyAddr: m.replyTo || bare(m.from), box }; } catch (e) { return fromImap(e); }
  }
  return { ...(await getMail(box.address, id, folder)), box };
}

/** Several of this person's mailboxes together, newest first, each email labelled with its mailbox. A mailbox that
 *  fails (or is not this person's) goes to `failed` with the reason; the others still show. */
export async function readMany(keys: BoxKey[], folder: Folder, user: Who, top = 30) {
  const boxes = await myBoxes(user);
  const chosen: Box[] = [];
  const failed: BoxFailure[] = [];
  const seen = new Set<string>();
  for (const k of [...new Set(keys)]) {
    const b = boxes.find((x) => x.key === k);
    if (!b) { failed.push(failure(k, null, refused(k))); continue; }
    // The same mailbox under two names (e.g. someone who logs in with the company address) is read once.
    const id = b.kind === "OUTSIDE" ? b.key : lower(b.address);
    if (seen.has(id)) continue;
    seen.add(id);
    chosen.push(b);
  }
  const got = await Promise.allSettled(chosen.map((b) => listFrom(b, folder, top)));
  const rows: BoxRow[] = [];
  got.forEach((g, i) => {
    if (g.status === "fulfilled") rows.push(...g.value.map((r) => ({ ...r, box: chosen[i].key })));
    else failed.push(failure(chosen[i].key, chosen[i], g.reason));
  });
  rows.sort((a, b) => b.at.getTime() - a.at.getTime());
  return { boxes, chosen, rows, failed };
}

// ---------- Microsoft Graph (test overrides only outside production) ----------

const testing = () => process.env.NODE_ENV !== "production";
const graphBase = () => (testing() && process.env.GRAPH_API_BASE) || "https://graph.microsoft.com";

/** GET, or POST when `post` is given (an answer of 202/204 returns null). */
async function graph(path: string, post?: unknown) {
  if (mailConfig().provider !== "graph") throw new MailboxError("NOT_CONFIGURED");
  const tk = (testing() && process.env.GRAPH_TEST_TOKEN) || (await graphAccessToken());
  if (!tk) throw new MailboxError("NOT_CONFIGURED");
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), post === undefined ? 15000 : 30000);
  let res: Response;
  try {
    res = await fetch(`${graphBase()}/v1.0${path}`, post === undefined
      ? { headers: { Authorization: `Bearer ${tk}`, Prefer: 'outlook.body-content-type="text"' }, signal: ctl.signal }
      : { method: "POST", headers: { Authorization: `Bearer ${tk}`, "Content-Type": "application/json" }, body: JSON.stringify(post), signal: ctl.signal });
  } catch (e) {
    // A send that never reached Microsoft did not go out; one cut halfway may have.
    const code = String((e as { cause?: { code?: string } }).cause?.code ?? "");
    if (post !== undefined && !/ECONNREFUSED|ENOTFOUND|EAI_AGAIN|CERT|TLS/i.test(code)) throw new MailboxError("UNCERTAIN");
    throw new MailboxError("OTHER", `No se pudo conectar con Microsoft (${code || (e as Error).name})`);
  } finally { clearTimeout(timer); }
  if (res.status === 401) forgetGraphToken();
  if (res.status === 401 || res.status === 403) throw new MailboxError("DENIED");
  if (res.status === 404) throw new MailboxError("NO_MAILBOX");
  if (!res.ok) throw new MailboxError("OTHER", `Microsoft Graph ${res.status}`);
  if (post !== undefined || res.status === 202 || res.status === 204) return null;
  return res.json();
}

type Addr = { emailAddress?: { name?: string; address?: string } };
type Raw = { id: string; subject?: string | null; from?: Addr; replyTo?: Addr[]; toRecipients?: Addr[]; receivedDateTime?: string; sentDateTime?: string; bodyPreview?: string; body?: { content?: string } };
const who = (a?: Addr) => { const n = a?.emailAddress?.name?.trim(); const e = a?.emailAddress?.address?.trim(); return n && e && n.toLowerCase() !== e.toLowerCase() ? `${n} <${e}>` : e || n || ""; };
const row = (m: Raw, folder: Folder): MailRow => ({
  id: m.id, subject: (m.subject ?? "").trim() || "(sin asunto)", from: who(m.from), to: (m.toRecipients ?? []).map(who).filter(Boolean).slice(0, 4).join(", "),
  at: new Date((folder === "out" ? m.sentDateTime : m.receivedDateTime) ?? m.receivedDateTime ?? m.sentDateTime ?? Date.now()), preview: (m.bodyPreview ?? "").replace(/\s+/g, " ").trim().slice(0, 220),
});

/** The latest emails of one folder, newest first. */
export async function listMail(address: string, folder: Folder, top = 30): Promise<MailRow[]> {
  const f = folder === "out" ? "sentitems" : "inbox";
  const order = folder === "out" ? "sentDateTime" : "receivedDateTime";
  const data = (await graph(`/users/${encodeURIComponent(address)}/mailFolders/${f}/messages?$top=${top}&$orderby=${order} desc&$select=id,subject,from,toRecipients,receivedDateTime,sentDateTime,bodyPreview`)) as { value?: Raw[] };
  return (data.value ?? []).map((m) => row(m, folder));
}

/** One email with its text. */
export async function getMail(address: string, id: string, folder: Folder): Promise<MailFull> {
  const m = (await graph(`/users/${encodeURIComponent(address)}/messages/${encodeURIComponent(id)}?$select=id,subject,from,replyTo,toRecipients,receivedDateTime,sentDateTime,bodyPreview,body`)) as Raw;
  return { ...row(m, folder), body: (m.body?.content ?? m.bodyPreview ?? "").replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim(),
    replyAddr: (m.replyTo?.[0]?.emailAddress?.address ?? m.from?.emailAddress?.address ?? "").trim() };
}

/** Is this address a mailbox SOLU can read in the company's Microsoft 365? For Gerencia's screen: "ok" or the code. */
export async function probeAddress(address: string): Promise<"ok" | MailboxCode> {
  try { await listMail(address, "in", 1); return "ok"; } catch (e) { return e instanceof MailboxError ? e.code : "OTHER"; }
}

/** The email as the case for "Crear Necesidad con IA". */
export function mailAsCase(m: MailFull, folder: Folder) {
  const head = folder === "out"
    ? `Correo que NOSOTROS enviamos (el cliente es quien lo recibió).\nPara: ${m.to || "—"}`
    : `Correo que RECIBIMOS.\nDe: ${m.from || "—"}`;
  return `${head}\nFecha: ${m.at.toISOString().slice(0, 10)}\nAsunto: ${m.subject}\n\n${m.body}`.slice(0, 7800);
}

// ---------- replying ----------

export const replySubject = (s: string) => (/^\s*re\s*:/i.test(s) ? s.trim() : `Re: ${s.trim()}`).slice(0, 250);
const html = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r?\n/g, "<br>");

export type ReplyResult = { status: "SENT" | "UNCERTAIN" | "DUPLICATE"; from: string; to: string };

/** Answers one RECEIVED email from the mailbox that received it.
 *  Microsoft 365 mailboxes: Microsoft's own reply (same conversation, the original quoted below, a copy in that
 *  mailbox's Sent Items). Outside mailboxes: through that mailbox's own outgoing server, in the same thread, with the
 *  original quoted and a copy in its sent folder. The same `idemKey` never sends twice. MAIL_DRY_RUN=1 writes the reply
 *  to the server log instead (tests). Errors come back as MailboxError. */
export async function replyFrom(key: BoxKey, id: string, text: string, user: Who & { name: string; lang?: string }, idemKey: string): Promise<ReplyResult> {
  const m = await readOne(key, "in", id, user);
  const box = m.box;
  const to = m.replyAddr;
  if (!to) throw new MailboxError("OTHER", "El correo no tiene a quién responder");
  const subject = replySubject(m.subject);
  let rec: { id: string };
  try {
    rec = await db.mailboxReply.create({ data: { idemKey, boxKey: key, fromAddr: box.address.slice(0, 200), toAddr: to.slice(0, 200), subject, sentById: user.id, sentByName: user.name } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const prior = await db.mailboxReply.findUnique({ where: { idemKey }, select: { status: true } });
      if (prior?.status !== "FAILED") return { status: "DUPLICATE", from: box.address, to };
      await db.mailboxReply.deleteMany({ where: { idemKey, status: "FAILED" } });
      return replyFrom(key, id, text, user, idemKey);
    }
    throw e;
  }
  try {
    const graphBox = box.kind !== "OUTSIDE";
    if (process.env.MAIL_DRY_RUN === "1" && !(graphBox && testing() && process.env.GRAPH_API_BASE)) {
      console.log(`[MAIL_DRY_RUN] reply from=${box.address} to=${to} subject=${subject} chars=${text.length}`);
    } else if (graphBox) {
      await graph(`/users/${encodeURIComponent(box.address)}/messages/${encodeURIComponent(id)}/reply`, { comment: html(text) });
    } else {
      const en = user.lang === "EN";
      const when = new Intl.DateTimeFormat(en ? "en-US" : "es-CO", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Bogota" }).format(m.at);
      const quoted = `${text}\n\n${en ? `On ${when}, ${m.from} wrote:` : `El ${when}, ${m.from} escribió:`}\n${m.body.split("\n").map((l) => `> ${l}`).join("\n")}`;
      try {
        await ownBoxSend({ to, subject, text: quoted, inReplyTo: m.messageId, references: m.references }, box.n);
      } catch (e) {
        const err = e as { code?: string; command?: string; responseCode?: number };
        if (err.command === "DATA" || (!err.responseCode && err.command !== "CONN" && /ETIMEDOUT|ECONNRESET|ESOCKET/.test(err.code ?? ""))) throw new MailboxError("UNCERTAIN");
        if (err.responseCode === 535 || err.code === "EAUTH") throw new MailboxError("X_AUTH");
        throw new MailboxError("OTHER", (e as Error).message?.slice(0, 160));
      }
    }
    await db.mailboxReply.update({ where: { id: rec.id }, data: { status: "SENT" } });
    return { status: "SENT", from: box.address, to };
  } catch (e) {
    const err = e instanceof ImapError ? (() => { try { return fromImap(e); } catch (x) { return x; } })() : e;
    const uncertain = err instanceof MailboxError && err.code === "UNCERTAIN";
    await db.mailboxReply.update({ where: { id: rec.id }, data: { status: uncertain ? "UNCERTAIN" : "FAILED", error: (err instanceof Error ? err.message : String(err)).slice(0, 300) } });
    if (uncertain) return { status: "UNCERTAIN", from: box.address, to };
    throw err;
  }
}
