"use client";

import { useEffect, useId, useMemo, useRef, useState, type RefObject } from "react";
import { COUNTRIES } from "@/lib/customer-fields";
import { findCountry, foldCountry, nearCountries, searchCountries, tidyCountryName, type CountryHit, type CountryRow } from "@/lib/country-search";
import { addCountry, addedCountries, removeCountry, type AddedCountry } from "@/app/(app)/country-actions";

// The country box (owner, 2026-12-17): type a name and the list narrows down to it. It knows the other names people
// use ("Inglaterra", "UK" → Reino Unido), forgives accents and a wrong letter, and a country that is not on the list
// can be added. The value is the country's code, or the NAME of an added one.
//
// With a `name` the box itself travels with the form and sends the country's name; the server turns it into the code
// (cleanCountryOrAdded). What is typed and not on the list then stops the form, saying so. Without a `name` it is part
// of a block that saves nothing (taxes with AI, DHL): the value goes back empty and the block says what is missing.

// The added countries are read once per page, when the first box opens, and shared by every box on it.
let added: AddedCountry[] | null = null;
let loading: Promise<void> | null = null;
const boxes = new Set<() => void>();
const setAdded = (list: AddedCountry[]) => { added = list; boxes.forEach((f) => f()); };
const load = () => (loading ??= addedCountries().then(setAdded, () => { loading = null; }));

type Row = CountryRow & { added?: boolean; mine?: boolean };
type Item = { k: "EMPTY" } | { k: "ROW"; hit: CountryHit<Row> } | { k: "ADD"; name: string };

export function CountryPicker({ lang, value, onChange, list = COUNTRIES, emptyLabel, name, required = false, canAdd = true, noMatch, label, inputRef }: {
  lang: "ES" | "EN"; value: string;
  /** `typed` = what was written and is not on the list (the value is then ""). */
  onChange: (value: string, typed: string) => void;
  list?: readonly CountryRow[];
  /** The words of the "no country" choice. Without it the box always keeps a country. */
  emptyLabel?: string;
  name?: string; required?: boolean; canAdd?: boolean;
  /** What to say when nothing fits and the list takes no additions. */
  noMatch?: string; label: string; inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const en = lang === "EN";
  const t = (es: string, e: string) => (en ? e : es);
  const id = useId();
  const own = useRef<HTMLInputElement>(null);
  const input = inputRef ?? own;
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState<string | null>(null); // null = the box shows the chosen country
  const [missing, setMissing] = useState("");
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [, redraw] = useState(0);
  useEffect(() => { const f = () => redraw((n) => n + 1); boxes.add(f); return () => { boxes.delete(f); }; }, []);

  const extra = canAdd ? added : null;
  const rows = useMemo<Row[]>(() => {
    const lead = (c: CountryRow) => (c.code === "CO" ? 0 : c.code === "US" ? 1 : 2);
    const base: Row[] = [...list].sort((a, b) => lead(a) - lead(b) || (en ? a.en.localeCompare(b.en, "en") : a.es.localeCompare(b.es, "es")));
    const more: Row[] = (extra ?? []).map((x) => ({ code: x.name, es: x.name, en: x.name, added: true, mine: x.mine }));
    return [...base.slice(0, 2), ...more, ...base.slice(2)];
  }, [list, extra, en]);
  const label1 = (c: CountryRow) => (en ? c.en : c.es);
  const chosen = value ? rows.find((c) => c.code === value) : undefined;
  const shown = chosen ? label1(chosen) : value;

  // A country set from outside (a document that was read, another box) replaces whatever was being typed.
  useEffect(() => { if (value) { setText(null); setMissing(""); } }, [value]);
  // Only a box that travels with a form can stop it.
  const missText = missing ? t(`«${missing}» no está en la lista de países: elige uno${canAdd ? " o agrégalo" : ""}.`, `“${missing}” is not on the country list: choose one${canAdd ? " or add it" : ""}.`) : "";
  useEffect(() => { input.current?.setCustomValidity(name ? missText : ""); }, [input, name, missText]);

  const query = text ?? "";
  const items = useMemo<Item[]>(() => {
    if (!query.trim()) return [...(emptyLabel ? [{ k: "EMPTY" } as Item] : []), ...rows.map((row): Item => ({ k: "ROW", hit: { row, via: null } }))];
    const hits = searchCountries(rows, query, en);
    if (hits.length) return hits.map((hit): Item => ({ k: "ROW", hit }));
    const typed = canAdd ? tidyCountryName(query) : null;
    return [...nearCountries(rows, query).map((hit): Item => ({ k: "ROW", hit })), ...(typed ? [{ k: "ADD", name: typed } as Item] : [])];
  }, [query, rows, en, emptyLabel, canAdd]);
  const none = !!query.trim() && !searchCountries(rows, query, en).length;

  useEffect(() => { if (open) menu.current?.querySelector(".on")?.scrollIntoView({ block: "nearest" }); }, [open, at]);

  function show() {
    if (canAdd && !added) void load();
    setFailed(false);
    if (open) return;
    setOpen(true);
    setAt(text ? 0 : Math.max(0, items.findIndex((x) => (x.k === "ROW" ? x.hit.row.code === value : !value))));
  }
  function choose(v: string) { setText(null); setMissing(""); setOpen(false); if (v !== value) onChange(v, ""); else if (missing) onChange(v, ""); }
  async function add(nameToAdd: string) {
    setBusy(true); setFailed(false);
    const r = await addCountry(nameToAdd).catch(() => null);
    setBusy(false);
    if (!r || !r.ok) { setFailed(true); return; }
    setAdded(r.list); choose(r.value);
  }
  const take = (x: Item | undefined) => { if (!x) return; if (x.k === "EMPTY") choose(""); else if (x.k === "ROW") choose(x.hit.row.code); else void add(x.name); };

  /** Leaving the box: what was typed becomes a country when there is no doubt which one it is. */
  async function settle(typed: string) {
    setOpen(false);
    if (!typed.trim()) { if (emptyLabel) choose(""); else setText(null); return; }
    const sure = () => {
      const all: Row[] = canAdd ? [...rows, ...(added ?? []).map((x) => ({ code: x.name, es: x.name, en: x.name }))] : rows;
      const hit = findCountry(all, typed); if (hit) return hit;
      const some = searchCountries(all, typed, en);
      return some.length === 1 && foldCountry(typed).length > 2 ? some[0].row : null;
    };
    let hit = sure();
    if (!hit && canAdd && !added) { await load(); hit = sure(); }
    if (hit) { choose(hit.code); return; }
    setMissing(typed.trim()); onChange("", typed.trim());
  }

  function onKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (!open) show(); else setAt((a) => Math.min(Math.max(a + (e.key === "ArrowDown" ? 1 : -1), 0), items.length - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); if (open) take(items[at]); else show(); }
    else if (e.key === "Escape" && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); setText(null); setMissing(""); }
    else if (e.key === "Tab" && open && text?.trim()) { const x = items[at]; if (x?.k === "ROW" && !none) choose(x.hit.row.code); }
  }

  return (
    <span className="cp">
      <input ref={input} type="text" name={name} required={required} maxLength={60} autoComplete="off" spellCheck={false}
        value={text ?? shown} placeholder={emptyLabel ?? t("Escribe o elige…", "Type or choose…")} aria-label={label} aria-invalid={missing ? true : undefined}
        role="combobox" aria-expanded={open} aria-controls={`${id}-l`} aria-autocomplete="list" aria-activedescendant={open && items[at] ? `${id}-${at}` : undefined}
        onFocus={(e) => { e.currentTarget.select(); show(); }} onClick={show}
        onChange={(e) => {
          const v = e.currentTarget.value;
          setText(v); setMissing(""); setAt(0);
          // Filled by SOLU itself (a form that came back with an error), not by a person typing.
          if (document.activeElement !== e.currentTarget) void settle(v); else setOpen(true);
        }}
        onBlur={() => { if (text === null) setOpen(false); else if (text !== missing || !missing) void settle(text); else setOpen(false); }}
        onKeyDown={onKey} />
      {open && (
        <div className="cp-menu" id={`${id}-l`} ref={menu} role="listbox" aria-label={label} onMouseDown={(e) => e.preventDefault()}>
          {none && <div className="cp-0">{!canAdd && noMatch ? noMatch : t(`«${query.trim()}» no está en la lista.`, `“${query.trim()}” is not on the list.`)}{items.some((x) => x.k === "ROW") ? t(" ¿Quisiste decir…?", " Did you mean…?") : ""}</div>}
          {items.map((x, n) => (
            <div key={x.k === "ROW" ? x.hit.row.code : x.k} id={`${id}-${n}`} role="option" aria-selected={n === at} className={`cp-o${n === at ? " on" : ""}${x.k === "ADD" ? " cp-add" : ""}`}
              onMouseMove={() => { if (at !== n) setAt(n); }} onClick={(e) => { e.preventDefault(); if (!busy) take(x); }}>
              {x.k === "EMPTY" ? <span>{emptyLabel}</span>
                : x.k === "ADD" ? <span>{busy ? t("Agregando…", "Adding…") : t(`+ Agregar «${x.name}» a la lista`, `+ Add “${x.name}” to the list`)}</span>
                : <>
                    <span>{label1(x.hit.row)}{x.hit.via && <small>{x.hit.via}</small>}{x.hit.row.added && <small>{t("agregado por el equipo", "added by the team")}</small>}</span>
                    {x.hit.row.added && x.hit.row.mine && (
                      <button type="button" tabIndex={-1} className="cp-x" title={t("Quitar de la lista. Lo que ya lo tiene escrito no cambia.", "Take off the list. What already has it written does not change.")}
                        onClick={(e) => { e.preventDefault(); e.stopPropagation(); void removeCountry(x.hit.row.code).then(setAdded, () => undefined); }}>{t("quitar", "remove")}</button>
                    )}
                  </>}
            </div>
          ))}
          {failed && <div className="cp-0 cp-bad" role="alert">{t("No se pudo agregar. Intenta otra vez.", "It could not be added. Try again.")}</div>}
        </div>
      )}
      {missing && !open && <span className="cp-miss" role="alert">{missText}</span>}
    </span>
  );
}
