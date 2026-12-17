"use server";

import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canManageAll } from "@/lib/permissions";
import { cleanCountry } from "@/lib/customer-fields";
import { foldCountry, tidyCountryName } from "@/lib/country-search";

// The countries that people added to the list (owner, 2026-12-17: "si no está, que te dé la opción de agregar").
// One list for the whole company, kept as a setting. Asked for by the country box when it opens
// (components/CountryPicker.tsx). A record keeps the country by its name, so taking a name off this list never
// changes a record that already has it.

const KEY = "addedCountries";
const MAX = 200;
type Added = { name: string; by: string };

async function read(): Promise<{ list: Added[]; version: number }> {
  const row = await db.marketSetting.findFirst({ where: { key: KEY }, orderBy: { version: "desc" } });
  const raw = Array.isArray(row?.value) ? (row.value as unknown[]) : [];
  const list = raw.flatMap((x) => { const o = x as { name?: unknown; by?: unknown } | null; const name = tidyCountryName(o?.name); return name ? [{ name, by: String(o?.by ?? "") }] : []; });
  return { list, version: row?.version ?? 0 };
}

/** Writes the list again from what is stored right now; if somebody saved in between, it reads again and retries. */
async function change(user: { name: string }, next: (list: Added[]) => Added[] | null) {
  for (let n = 0; n < 3; n++) {
    const cur = await read();
    const list = next(cur.list);
    if (!list) return cur.list;
    try { await db.marketSetting.create({ data: { key: KEY, version: cur.version + 1, value: list, updatedByName: user.name } }); return list; } catch (e) { if ((e as { code?: string }).code !== "P2002" || n === 2) throw e; }
  }
  return [];
}

export type AddedCountry = { name: string; mine: boolean };
const view = (list: Added[], user: Parameters<typeof canManageAll>[0] & { name: string }): AddedCountry[] => list.map((x) => ({ name: x.name, mine: x.by === user.name || canManageAll(user) }));

export async function addedCountries(): Promise<AddedCountry[]> {
  const user = await requireUser();
  return view((await read()).list, user);
}

/** Adds a country by its name. One that SOLU already knows under another name is not added: its code comes back. */
export async function addCountry(text: string): Promise<{ ok: true; value: string; list: AddedCountry[] } | { ok: false }> {
  const user = await requireUser();
  if (user.role === "JUNTA") return { ok: false };
  const known = cleanCountry(text);
  const name = known ? null : tidyCountryName(text);
  if (!known && !name) return { ok: false };
  let value = known ?? name!;
  const list = await change(user, (cur) => {
    if (!name) return null;
    const same = cur.find((x) => foldCountry(x.name) === foldCountry(name));
    if (same) { value = same.name; return null; }
    return cur.length >= MAX ? null : [...cur, { name, by: user.name }];
  });
  return { ok: true, value, list: view(list, user) };
}

/** Takes an added name off the list: only the person who added it, Gerencia or Dirección Comercial. */
export async function removeCountry(name: string): Promise<AddedCountry[]> {
  const user = await requireUser();
  const list = await change(user, (cur) => {
    const hit = cur.find((x) => x.name === name);
    return hit && (hit.by === user.name || canManageAll(user)) ? cur.filter((x) => x !== hit) : null;
  });
  return view(list, user);
}
