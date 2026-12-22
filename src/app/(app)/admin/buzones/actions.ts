"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canManageMailboxes } from "@/lib/permissions";
import { mailConfig } from "@/lib/mail";
import { loginOwners } from "@/lib/mailbox";
import { imapBoxes, imapList, isOutsideNumber, ImapError } from "@/lib/mailbox-imap";
import { refreshApp } from "@/lib/revalidate";

// EQUIPO → Buzones compartidos (cierre de órdenes, part 5; owner 2026-12-22): only Gerencia adds a team mailbox of the
// company's Microsoft 365 (only its address: never a password) and names who opens it. Outside mailboxes stay in
// Render; here they can only be tested.

const PAGE = "/admin/buzones";
const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i;

async function gerencia() {
  const user = await requireUser();
  if (!canManageMailboxes(user)) redirect("/mi-dia");
  return user;
}

/** Only real, active people of SOLU; anything else in the form is ignored. */
async function chosenPeople(fd: FormData) {
  const ids = [...new Set(fd.getAll("people").map(String).filter((x) => /^[A-Za-z0-9_-]{6,40}$/.test(x)))].slice(0, 200);
  if (!ids.length) return [];
  return (await db.user.findMany({ where: { id: { in: ids }, active: true }, select: { id: true } })).map((u) => u.id);
}

export async function addTeamMailbox(fd: FormData) {
  const user = await gerencia();
  const address = String(fd.get("address") ?? "").trim().toLowerCase().slice(0, 200);
  if (!EMAIL.test(address)) redirect(`${PAGE}?err=direccion#agregar`);
  const label = (String(fd.get("label") ?? "").trim() || address.split("@")[0]).slice(0, 60);
  // A person's own mailbox opens only for that person, always: it is never shared here.
  const own = (await loginOwners([address])).get(address);
  if (own) redirect(`${PAGE}?err=propio&who=${encodeURIComponent(own.name)}#agregar`);
  if (mailConfig().from && mailConfig().from!.trim().toLowerCase() === address) redirect(`${PAGE}?err=empresa#agregar`);
  if (imapBoxes().some((b) => b.address.trim().toLowerCase() === address)) redirect(`${PAGE}?err=render#agregar`);
  const prior = await db.teamMailbox.findUnique({ where: { address }, select: { id: true, removedAt: true } });
  if (prior && !prior.removedAt) redirect(`${PAGE}?err=repetido#tb-${prior.id}`);
  const people = await chosenPeople(fd);
  const id = await db.$transaction(async (tx) => {
    const box = prior
      ? await tx.teamMailbox.update({ where: { id: prior.id }, data: { label, removedAt: null, removedByName: null, addedById: user.id, addedByName: user.name } })
      : await tx.teamMailbox.create({ data: { address, label, addedById: user.id, addedByName: user.name } });
    await tx.teamMailboxAccess.deleteMany({ where: { mailboxId: box.id } });
    for (const userId of people) await tx.teamMailboxAccess.create({ data: { mailboxId: box.id, userId, grantedByName: user.name } });
    return box.id;
  });
  refreshApp();
  redirect(`${PAGE}?ok=agregado#tb-${id}`);
}

export async function saveTeamAccess(fd: FormData) {
  const user = await gerencia();
  const id = String(fd.get("id") ?? "").slice(0, 40);
  const box = await db.teamMailbox.findFirst({ where: { id, removedAt: null }, select: { id: true } });
  if (!box) redirect(PAGE);
  const people = await chosenPeople(fd);
  await db.$transaction(async (tx) => {
    await tx.teamMailboxAccess.deleteMany({ where: { mailboxId: box.id, userId: { notIn: people } } });
    const have = new Set((await tx.teamMailboxAccess.findMany({ where: { mailboxId: box.id }, select: { userId: true } })).map((a) => a.userId));
    for (const userId of people) if (!have.has(userId)) await tx.teamMailboxAccess.create({ data: { mailboxId: box.id, userId, grantedByName: user.name } });
  });
  refreshApp();
  redirect(`${PAGE}?ok=personas#tb-${box.id}`);
}

/** Taken out of SOLU: nobody opens it from now on. Kept for the history; adding the same address again brings it back. */
export async function removeTeamMailbox(fd: FormData) {
  const user = await gerencia();
  const id = String(fd.get("id") ?? "").slice(0, 40);
  const box = await db.teamMailbox.findFirst({ where: { id, removedAt: null }, select: { id: true } });
  if (!box) redirect(PAGE);
  await db.$transaction(async (tx) => {
    await tx.teamMailboxAccess.deleteMany({ where: { mailboxId: box.id } });
    await tx.teamMailbox.update({ where: { id: box.id }, data: { removedAt: new Date(), removedByName: user.name } });
  });
  refreshApp();
  redirect(`${PAGE}?ok=quitado`);
}

/** «Probar conexión» of a mailbox set in Render: SOLU connects and says whether it works. Nothing of it is shown. */
export async function probeOutside(fd: FormData) {
  await gerencia();
  const n = Number(fd.get("n"));
  if (!isOutsideNumber(n)) redirect(PAGE);
  let r = "ok";
  try { await imapList("in", 1, n); }
  catch (e) { r = e instanceof ImapError ? e.code : "OTHER"; }
  redirect(`${PAGE}?probe=${n}&r=${r}#rb-${n}`);
}
