// Sections by name. A person types the name of a section in the search bar and SOLU takes them there:
// "reuniones" opens MI DÍA → Reuniones, "compras internas" opens OPERACIONES → Comprar → Compras internas.
// Plain words, no AI. This file imports nothing on purpose: the top bar runs it in the browser, so the answer
// is there on every keystroke, and the server runs the same rules for /buscar and «Pregúntale a SOLU».
// The list of places itself comes from the menu (src/lib/sections.ts), already cut to what the person may open.

export type Place = {
  href: string;
  /** Name as the menu or the screen shows it, in the person's language. */
  name: string;
  /** "MI DÍA → Reuniones": where it is, written the way the Guía de campo writes a path. */
  path: string;
  /** Module, for its icon and colour; null = it belongs to every screen. */
  mod: string | null;
  /** Every name it answers to, already plain: [0] the name shown, [1] the same name in the other language, then other names people use. */
  names: string[];
  /** Its module, group and (for a place inside a screen) its tab, both languages, plain: "administracion compras internas" picks the one in Administración. */
  ctx: string;
  /** Loose words about what is done there, plain. They find the place, but never open it on Enter. */
  kw: string;
  /** Menu order: when two places fit equally, the first in the menu goes first. */
  order: number;
};
export type PlaceMatch = { place: Place; score: number; exact: boolean };

/** Lower case, no accents, no punctuation. */
export const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

// Words that name no section: "ir a reuniones", "abrir la pestaña compras internas", "where is the budget".
const FILLER = new Set("a al de del el la las los en y e o por para con un una the of to and for in on is ir abrir abre abreme ver ve llevame lleva donde esta estan queda como seccion secciones pestana pestanas pantalla modulo menu tab section screen open go show where quiero necesito".split(" "));

/** The words that say which place: fillers out, single letters out (a single digit stays: "Top 5"). */
function words(text: string): string[] {
  const all = text.split(" ").filter((w) => w.length > 1 || /\d/.test(w));
  const content = all.filter((w) => !FILLER.has(w));
  return content.length ? content : all;
}

const plural = (a: string, b: string) => a === b + "s" || a === b + "es" || b === a + "s" || b === a + "es";
/** 3 = the same word; 2.9 = the same word in singular or plural; 2 = the person is still typing it; 1 = same family ("facturación", "facturar"). */
function fit(q: string, w: string): number {
  if (q === w) return 3;
  if (plural(q, w)) return 2.9;
  if (q.length >= 3 && w.startsWith(q)) return 2;
  let k = 0;
  while (k < q.length && k < w.length && q[k] === w[k]) k++;
  return k >= 6 ? 1 : 0;
}

type Ready = { names: string[][]; ctx: string[]; kw: string[] };
const READY = new WeakMap<Place, Ready>();
function ready(p: Place): Ready {
  let r = READY.get(p);
  if (!r) { r = { names: p.names.map(words), ctx: words(p.ctx), kw: words(p.kw) }; READY.set(p, r); }
  return r;
}

/** How well the words typed name this place under one of its names. Every word typed must be about the place. */
function scoreName(q: string[], name: string[], r: Ready): { score: number; exact: boolean } | null {
  const hit = name.map(() => 0);
  let inName = 0, strength = 0, whole = 0, around = 0, loose = 0, last = -1, inOrder = true;
  for (const w of q) {
    let best = 0, at = -1;
    name.forEach((n, i) => { const f = fit(w, n); if (f > best || (f === best && f > 0 && hit[i] < hit[at])) { best = f; at = i; } });
    if (best) { inName++; strength += best; if (best >= 2.9) whole++; hit[at] = Math.max(hit[at], best); if (at < last) inOrder = false; last = at; }
    else if (r.ctx.some((n) => fit(w, n) >= 2)) around++;
    else if (r.kw.some((n) => fit(w, n) >= 2)) loose++;
    else return null;
  }
  // Only loose words: found, never certain. Only the module or the group: that is the module's own row, not this one.
  if (!inName) return loose ? { score: 38 + Math.min(loose, 3), exact: false } : null;
  const covered = hit.filter((h) => h > 0).length;
  // The whole name, word for word, and nothing typed that is not its name, its module or its group.
  const exact = covered === name.length && hit.every((h) => h >= 2.9) && whole === inName && !loose;
  // Between two that fit whole: the one whose own name holds more of what was typed, in the order it was typed
  // («equipo mi desarrollo» is Mi desarrollo, not Desarrollo de mi equipo), then the one written exactly so.
  if (exact) return { score: 100 + inName + (around ? 0.5 : 0) - (inOrder ? 0 : 2) - (inName * 3 - strength) * 10, exact: true };
  return { score: 50 + 30 * (covered / name.length) + 4 * (strength / inName) - 5 * loose, exact: false };
}

/** A code, an invoice number, a tax ID: that is a search for a record, never the name of a section. */
const looksLikeRecord = (q: string) => /\d{4,}/.test(q) || /^[a-z]{1,3}-\d/i.test(q.trim());

/**
 * The places whose name fits what was typed, best first. `exact` = the words typed are the whole name of the place
 * (in either language, singular or plural, or another name people use for it): that one opens on Enter.
 */
export function searchPlaces(typed: string, places: Place[], max = 6): PlaceMatch[] {
  if (looksLikeRecord(typed)) return [];
  const text = plain(typed);
  if (text.length < 2) return [];
  const q = [...new Set(words(text))];
  if (!q.length || q.length > 8) return [];
  const out: PlaceMatch[] = [];
  for (const place of places) {
    const r = ready(place);
    let best: { score: number; exact: boolean } | null = null;
    r.names.forEach((name, k) => {
      if (!name.length) return;
      const s = scoreName(q, name, r);
      if (!s) return;
      // Another name people use counts a little less than the name on the menu.
      const score = s.score - (k >= 2 ? 0.5 : 0);
      if (!best || score > best.score) best = { score, exact: s.exact };
    });
    if (best) out.push({ place, score: (best as { score: number }).score, exact: (best as { exact: boolean }).exact });
  }
  return out.sort((a, b) => b.score - a.score || a.place.order - b.place.order).slice(0, max);
}
