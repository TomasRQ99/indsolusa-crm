"use server";

import { redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireRole, requireUser } from "@/lib/auth";
import { refreshApp } from "@/lib/revalidate";
import { fText } from "@/lib/fd";
import { bogotaInputs, bogotaToUtc, clientDocFromForm, isOpenStatus, mayChangeMeeting, readInvitation } from "@/lib/meeting-rules";
import { linkMeetingAccount, newAgentKey } from "@/lib/meetings";

// MI DÍA → Reuniones: ask the note-taking assistant to join a Teams meeting, cancel it, and look over the document
// for the customer. SOLU itself never joins a meeting and never sends anything: the assistant (a program on a
// company computer) picks the meeting up from here, and a person shares the result.

const home = (qs: string): never => { refreshApp(); redirect(`/mi-dia/reuniones?${qs}`); };
const OPEN = ["WAITING", "CLAIMED", "LOBBY", "WRITING", "WRITING_UP"];

export async function addMeeting(fd: FormData) {
  const user = await requireUser();
  if (user.role === "JUNTA") home("err=permiso");
  const inv = readInvitation(String(fd.get("invitation") ?? ""));
  if (!inv) home("err=enlace#nueva");
  // The people in the meeting must be told: without that promise the assistant is not sent.
  if (fd.get("consent") !== "1") home("err=aviso#nueva");
  const now = new Date();
  let startsAt = now;
  // No hour typed = it has started or is about to: the assistant goes in as soon as it sees it.
  const time = String(fd.get("time") ?? "").trim();
  if (time) {
    const at = bogotaToUtc(String(fd.get("day") ?? "").trim() || bogotaInputs(now).day, time);
    if (!at || at.getTime() > now.getTime() + 120 * 86_400_000) home("err=fecha#nueva");
    if (at!.getTime() < now.getTime() - 90 * 60_000) home("err=pasada#nueva");
    startsAt = at!;
  }
  let accountId = fText(fd, "accountId", 40);
  const dealId = fText(fd, "dealId", 40);
  let sellerKey = fd.get("sellerKey") === "CO" ? "CO" : "USA";
  let customer = "";
  if (dealId) {
    const d = await db.deal.findUnique({ where: { id: dealId }, select: { accountId: true, sellerKey: true, account: { select: { name: true } } } });
    if (!d) home("err=datos#nueva");
    accountId = d!.accountId; sellerKey = d!.sellerKey === "CO" ? "CO" : "USA"; customer = d!.account.name;
  } else if (accountId) {
    const a = await db.account.findUnique({ where: { id: accountId }, select: { name: true } });
    if (!a) home("err=datos#nueva");
    customer = a!.name;
  }
  // The same meeting asked twice: one assistant is enough.
  const dup = await db.meeting.findFirst({ where: { link: inv!.link, status: { in: OPEN } }, select: { id: true, ownerId: true } });
  if (dup) { if (dup.ownerId === user.id) redirect(`/mi-dia/reuniones/${dup.id}?ok=ya`); home("err=repetida#nueva"); }
  const lang = fd.get("lang") === "en" ? "en" : "es";
  const title = fText(fd, "title", 140) ?? (customer ? (lang === "en" ? `Meeting with ${customer}` : `Reunión con ${customer}`) : lang === "en" ? "Teams meeting" : "Reunión por Teams");
  const m = await db.meeting.create({ data: {
    ownerId: user.id, title, link: inv!.link, linkHint: inv!.hint, startsAt, lang, screens: fd.get("screens") === "1", sellerKey,
    accountId: accountId ?? null, dealId: dealId ?? null, guests: fText(fd, "guests", 1500), purpose: fText(fd, "purpose", 500),
  }, select: { id: true } });
  home(`ok=agendada&id=${m.id}#proximas`);
}

export async function cancelMeeting(id: string) {
  const user = await requireUser();
  const m = await db.meeting.findUnique({ where: { id }, select: { ownerId: true, status: true } });
  if (!m || !mayChangeMeeting(user, m)) home("err=permiso");
  if (!isOpenStatus(m!.status)) { refreshApp(); redirect(`/mi-dia/reuniones/${id}?err=cerrada`); }
  // The link goes with it: it carries the meeting's passcode and nobody needs it any more.
  await db.meeting.update({ where: { id }, data: { status: "CANCELLED", statusAt: new Date(), statusNote: `Cancelada por ${user.name}`, link: null } });
  refreshApp();
  redirect(`/mi-dia/reuniones/${id}?ok=cancelada`);
}

/** The person read the document for the customer and saves it (with or without changes): from then on it is theirs,
 *  not the assistant's draft. What is typed is always kept; the page that shows it refuses internal words. */
export async function saveClientDoc(id: string, fd: FormData) {
  const user = await requireUser();
  const m = await db.meeting.findUnique({ where: { id }, select: { ownerId: true, status: true } });
  if (!m || !mayChangeMeeting(user, m)) home("err=permiso");
  if (m!.status !== "DONE") { refreshApp(); redirect(`/mi-dia/reuniones/${id}?err=cerrada`); }
  const doc = clientDocFromForm((k) => String(fd.get(k) ?? ""));
  if (!doc) { refreshApp(); redirect(`/mi-dia/reuniones/${id}/documento?err=titulo`); }
  await db.meeting.update({ where: { id }, data: { clientDoc: doc as unknown as Prisma.InputJsonValue } });
  refreshApp();
  redirect(`/mi-dia/reuniones/${id}?ok=documento#cliente`);
}

/** Back to what the assistant wrote. */
export async function resetClientDoc(id: string) {
  const user = await requireUser();
  const m = await db.meeting.findUnique({ where: { id }, select: { ownerId: true } });
  if (!m || !mayChangeMeeting(user, m)) home("err=permiso");
  await db.meeting.update({ where: { id }, data: { clientDoc: Prisma.DbNull } });
  refreshApp();
  redirect(`/mi-dia/reuniones/${id}/documento?ok=original`);
}

/** A new key for the assistant's computer. The old one stops working. Shown once, never stored in clear. */
export async function createAgentKey(_prev: unknown, _fd: FormData): Promise<{ key: string }> {
  const user = await requireRole("GERENCIA");
  const key = await newAgentKey(user.name);
  refreshApp();
  return { key };
}

/** After the meeting: which customer it was with. The meeting is then recorded once in that customer's history. */
export async function linkAccount(id: string, fd: FormData) {
  const user = await requireUser();
  const m = await db.meeting.findUnique({ where: { id }, select: { ownerId: true } });
  if (!m || !mayChangeMeeting(user, m)) home("err=permiso");
  const accountId = String(fd.get("accountId") ?? "");
  if (!accountId) { refreshApp(); redirect(`/mi-dia/reuniones/${id}?err=cliente#cliente-anotar`); }
  const r = await linkMeetingAccount(id, accountId);
  refreshApp();
  redirect(r === "ok" ? `/mi-dia/reuniones/${id}?ok=cliente#dolores` : `/mi-dia/reuniones/${id}?err=${r === "closed" ? "cerrada" : "cliente"}`);
}
