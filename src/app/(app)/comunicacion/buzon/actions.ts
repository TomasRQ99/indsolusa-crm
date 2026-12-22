"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { MailboxError, parseBox, replyFrom, type BoxKey } from "@/lib/mailbox";

const listOf = (sel: string, key: BoxKey) => {
  const keys = sel.split(",").map(parseBox).filter((k): k is BoxKey => !!k).slice(0, 12);
  return keys.length ? keys : [key];
};

/** «Enviar respuesta»: answers one received email from the mailbox that received it (rules in mailbox.ts). */
export async function replyMail(fd: FormData) {
  const user = await requireUser();
  const key = parseBox(fd.get("b"));
  const id = String(fd.get("id") ?? "").slice(0, 400);
  const sel = String(fd.get("sel") ?? "").slice(0, 600);
  if (!key || !id) redirect("/comunicacion/buzon?f=in");
  const here = (q: string) => `/comunicacion/buzon/responder?${new URLSearchParams({ b: key, id, sel })}&${q}`;
  const text = String(fd.get("text") ?? "").replace(/\r/g, "").trim().slice(0, 20000);
  if (!text) redirect(here("err=vacio#respuesta"));
  const idem = String(fd.get("idem") ?? "").trim();
  if (!/^[A-Za-z0-9-]{16,64}$/.test(idem)) redirect(here("err=OTHER#respuesta"));
  let status: "SENT" | "UNCERTAIN" | "DUPLICATE";
  try {
    status = (await replyFrom(key, id, text, user, `mbx:${idem}`)).status;
  } catch (e) {
    const code = e instanceof MailboxError ? e.code : "OTHER";
    const msg = e instanceof Error && e.message !== code ? e.message.slice(0, 160) : "";
    redirect(here(`err=${code}${msg ? `&msg=${encodeURIComponent(msg)}` : ""}#respuesta`));
  }
  const back = new URLSearchParams([...listOf(sel, key).map((k) => ["b", k] as [string, string]), ["f", "in"], ["ok", status === "UNCERTAIN" ? "incierto" : "respondido"], ["de", key]]);
  redirect(`/comunicacion/buzon?${back}#ok`);
}
