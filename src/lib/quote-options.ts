// Several quotes of one Need at the same time, each from its own source (owner, 2026-12-17: "the option to make 2
// quotes with different sources, since we may locate different companies that sell the product under different prices
// and circumstances … to give the customer options"). Pure rules, no database: which quote the Need's own value and
// costs follow, which ones are still options for the customer, and why a closed one was closed.
//
// A quote NUMBER is one option; its revisions are versions of that same option.

export type OptQuote = {
  number: string;
  rev: number;
  status: string; // DRAFT | PRESENTED | SUPERSEDED | ACCEPTED | DECLINED
  createdAt: Date;
  presentedAt: Date | null;
  supplyPrimary: string | null;
};

/** Two texts name the same source when only capitals, accents, punctuation or spaces differ. */
export const sourceKey = (s: string | null | undefined) =>
  (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The source in a few words, for lists: its first line, cut at a whole word. */
export function sourceShort(s: string | null | undefined, max = 60): string | null {
  const line = (s ?? "").split("\n").map((x) => x.trim()).find(Boolean);
  if (!line) return null;
  return line.length <= max ? line : `${line.slice(0, max).replace(/\s+\S*$/, "")}…`;
}

/** What the Need already says about where it comes from, as the source of its first quote: the supplier picked when
 *  that supplier is the one written down, otherwise the first line of «Fuente» (without links or prices seen online). */
export function needSource(note: string | null | undefined, located: string | null | undefined): string | null {
  const line = (note ?? "").split("\n").map((x) => x.trim()).find(Boolean) ?? null;
  if (!line) return located?.trim() || null;
  if (located && sourceKey(line).includes(sourceKey(located))) return located.trim();
  return line.replace(/^Fuente \(internet\):\s*/i, "").split(" · http")[0].trim().slice(0, 300) || null;
}

const at = (d: Date | null) => (d ? d.getTime() : 0);
const first = <T extends OptQuote>(qs: T[], number: string) => {
  const own = qs.filter((q) => q.number === number);
  const shown = own.filter((q) => q.presentedAt).map((q) => at(q.presentedAt));
  return { shown: shown.length ? Math.min(...shown) : Infinity, made: Math.min(...own.map((q) => at(q.createdAt))) };
};

/** When a quote is presented only the DAY is known. Two options presented the same day would tie, and the Need would
 *  follow the one written first instead of the one the customer saw first. Each next one of the same day is kept one
 *  thousandth of a second later: the same day on every screen, and the order is not lost. */
export function presentedMoment(on: Date, qs: OptQuote[]): Date {
  const sameDay = qs.map((q) => at(q.presentedAt)).filter((x) => x >= on.getTime() && x < on.getTime() + 864e5);
  return sameDay.length ? new Date(Math.max(...sameDay) + 1) : on;
}

/** The quote the Need itself follows (its value, its costs, its source).
 *  · the one the customer accepted, once there is one;
 *  · before that, the option presented first. A second option from ANOTHER source never changes the Need by itself;
 *  · a newer quote from the SAME source replaces it (that is a new price of the same thing, not another option).
 *  With nothing presented, the same rules over the drafts. */
export function needQuote<T extends OptQuote>(qs: T[]): T | null {
  const accepted = qs.filter((q) => q.status === "ACCEPTED").sort((a, b) => at(b.presentedAt) - at(a.presentedAt) || at(b.createdAt) - at(a.createdAt))[0];
  if (accepted) return accepted;
  for (const status of ["PRESENTED", "DRAFT"]) {
    const live = qs.filter((q) => q.status === status);
    if (!live.length) continue;
    const lead = [...live].sort((a, b) => {
      const x = first(qs, a.number), y = first(qs, b.number);
      return (x.shown === y.shown ? 0 : x.shown - y.shown) || x.made - y.made || a.number.localeCompare(b.number);
    })[0];
    const key = sourceKey(lead.supplyPrimary);
    return live.filter((q) => sourceKey(q.supplyPrimary) === key).sort((a, b) => at(b.presentedAt) - at(a.presentedAt) || at(b.createdAt) - at(a.createdAt) || b.rev - a.rev)[0];
  }
  return null;
}

export const needNumber = (qs: OptQuote[]) => needQuote(qs)?.number ?? null;

/** Does this quote go with the Need's own source? False for an option from another source: the Need's costs, its
 *  supplier, its DHL and tax calculations and its reminders are not about that quote. */
export function followsNeed(q: OptQuote, qs: OptQuote[]) {
  const main = needQuote(qs);
  return !main || main.number === q.number || sourceKey(main.supplyPrimary) === sourceKey(q.supplyPrimary);
}

/** The quote whose figures stand for the Need in statistics: the one it follows; with none alive, the last presented. */
export function figureQuote<T extends OptQuote>(qs: T[]): T | null {
  const live = qs.filter((q) => q.status === "ACCEPTED" || q.status === "PRESENTED");
  return needQuote(live) ?? [...qs].filter((q) => q.presentedAt).sort((a, b) => at(b.presentedAt) - at(a.presentedAt) || at(b.createdAt) - at(a.createdAt))[0] ?? null;
}

/** The customer said no to the Need: one of its quotes was refused and no other one is still waiting or accepted. */
export const needRefused = (qs: { status: string }[]) =>
  qs.some((q) => q.status === "DECLINED") && !qs.some((q) => q.status === "PRESENTED" || q.status === "ACCEPTED");

/** The options still open (or accepted), one row per number, oldest first. `draft` = a revision being prepared. */
export function liveOptions<T extends OptQuote>(qs: T[]): { number: string; q: T; draft: T | null }[] {
  const out: { number: string; q: T; draft: T | null; made: number }[] = [];
  for (const number of new Set(qs.map((q) => q.number))) {
    const own = qs.filter((q) => q.number === number);
    const draft = own.filter((q) => q.status === "DRAFT").sort((a, b) => b.rev - a.rev)[0] ?? null;
    const shown = own.find((q) => q.status === "ACCEPTED") ?? own.find((q) => q.status === "PRESENTED") ?? null;
    const q = shown ?? draft;
    if (q) out.push({ number, q, draft: shown ? draft : null, made: first(qs, number).made });
  }
  return out.sort((a, b) => a.made - b.made || a.number.localeCompare(b.number)).map(({ made: _m, ...x }) => x);
}

/** Why a quote that is no longer in force was closed. A presented quote that nobody replaced with a revision is an
 *  option the customer did not take: it is never counted as a lost sale. */
export function closedAs(q: OptQuote, qs: OptQuote[]): "REPLACED" | "NOT_CHOSEN" | "DISCARDED" | null {
  if (q.status !== "SUPERSEDED") return null;
  if (!q.presentedAt) return "DISCARDED";
  return qs.some((x) => x.number === q.number && x.rev > q.rev && x.presentedAt) ? "REPLACED" : "NOT_CHOSEN";
}
