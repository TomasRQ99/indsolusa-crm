"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { COUNTRIES, type Place } from "@/lib/customer-fields";
import { addressFormat, matchRegion } from "@/lib/address-formats";

// A customer has two addresses, asked apart: billing and shipping. When the goods go to the billing address,
// the person ticks "same as billing" instead of typing it twice. Used by Nueva Necesidad and by the customer's page.
// The country is asked first: the other boxes take that country's words and lists (departamento, state, emirate,
// ZIP code, P.O. Box…).

type Lang = "ES" | "EN";

/** After a form is saved the browser puts every box back to what it showed when the page opened. A box that lives in
 *  state (country, state, "same as billing") then showed the old value ("Elegir…" on a customer that had none) while
 *  still holding what the person chose, and a second "Guardar" stored that old or empty value over the new one
 *  (found 2026-12-11; seen on the local copy: Colombia / Arauca saved, boxes back on United States, second save stored
 *  United States with no state). This counts the resets of the form around `ref`: used as a `key`, it draws those
 *  boxes again from the state. */
function useFormResets(ref: RefObject<HTMLSelectElement | HTMLInputElement | null>) {
  const [n, setN] = useState(0);
  useEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    const on = () => setN((x) => x + 1);
    form.addEventListener("reset", on);
    return () => form.removeEventListener("reset", on);
  }, [ref]);
  return n;
}

/** The state box of one country: a list to choose from where we have it, a free box elsewhere. What was already
 *  written and is not on the list stays as one more option, so nothing is lost. */
export function RegionInput({ lang, name, country, value, onChange, required = false }: { lang: Lang; name: string; country: string; value: string; onChange: (v: string) => void; required?: boolean }) {
  const f = addressFormat(country);
  if (!f.regions) return <input name={name} required={required} maxLength={120} value={value} onChange={(e) => onChange(e.currentTarget.value)} autoComplete="off" />;
  const known = matchRegion(country, value);
  return (
    <select name={name} required={required} value={known ?? value} onChange={(e) => onChange(e.currentTarget.value)}>
      <option value="">{lang === "EN" ? "Choose…" : "Elegir…"}</option>
      {value && !known && <option value={value}>{value}</option>}
      {f.regions.map((r) => <option key={r} value={r}>{r}</option>)}
    </select>
  );
}

/** What the state box keeps when the country changes: the same place if that country has it, nothing if the new
 *  country has its own list, what was typed otherwise. */
export const regionFor = (country: string, region: string) => matchRegion(country, region) ?? (addressFormat(country).regions ? "" : region);

/** The five boxes of one address. Names are `${prefix}Country`, `${prefix}Region`, `${prefix}City`, `${prefix}PostalCode`,
 *  `${prefix}Address`; without a prefix, `country`, `region`, `city`, `postalCode`, `address`. */
export function PlaceBoxes({ lang, prefix, value, need = false }: { lang: Lang; prefix: string; value?: Place | null; need?: boolean }) {
  const en = lang === "EN";
  const t = (es: string, e: string) => (en ? e : es);
  const n = (k: string) => (prefix ? `${prefix}${k}` : k[0].toLowerCase() + k.slice(1));
  const [country, setCountry] = useState(value?.country ?? "");
  const [region, setRegion] = useState(() => matchRegion(value?.country, value?.region) ?? value?.region ?? "");
  const first = useRef<HTMLSelectElement>(null);
  const resets = useFormResets(first);
  const f = addressFormat(country);
  const star = need ? " *" : "";
  const regionNeeded = need && f.regionNeeded;
  return (
    <>
      <label>{t("País", "Country")}{star}
        <select key={resets} ref={first} name={n("Country")} required={need} value={country} onChange={(e) => { const c = e.currentTarget.value; setCountry(c); setRegion((r) => regionFor(c, r)); }}>
          <option value="">{t("Elegir…", "Choose…")}</option>
          {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{en ? c.en : c.es}</option>)}
        </select>
      </label>
      <label>{t("Dirección (calle y número)", "Address (street and number)")}{star}
        <input name={n("Address")} required={need} maxLength={300} defaultValue={value?.address ?? ""} placeholder={`${t("Ej.:", "E.g.:")} ${f.street ?? t("Calle 100 # 8A-55, oficina 301", "8300 NW 53rd St, Suite 350")}`} autoComplete="off" />
      </label>
      <div className="adr-row">
        <label>{t("Ciudad", "City")}{star}<input name={n("City")} required={need} maxLength={120} defaultValue={value?.city ?? ""} autoComplete="off" /></label>
        <label>{f.region[en ? 1 : 0]}{regionNeeded ? " *" : ""}
          <RegionInput key={resets} lang={lang} name={n("Region")} country={country} value={region} onChange={setRegion} required={regionNeeded} />
        </label>
      </div>
      <div className="adr-row">
        <label>{f.postal[en ? 1 : 0]}
          <input name={n("PostalCode")} maxLength={20} defaultValue={value?.postalCode ?? ""} placeholder={f.postalExample ? `${t("Ej.:", "E.g.:")} ${f.postalExample}` : ""} autoComplete="off" />
          {f.noPostal && <span className="src">{t("Este país no usa código postal: puedes dejarlo vacío.", "This country has no postal codes: you can leave it empty.")}</span>}
        </label>
      </div>
    </>
  );
}

/** The shipping address with its "same as billing" box. Sends `shipSame` and, when unticked, the `ship…` boxes. */
export function ShippingBlock({ lang, shipping, same = true, need = false }: { lang: Lang; shipping?: Place | null; same?: boolean; need?: boolean }) {
  const t = (es: string, en: string) => (lang === "EN" ? en : es);
  const [eq, setEq] = useState(same);
  const box = useRef<HTMLInputElement>(null);
  const resets = useFormResets(box);
  return (
    <>
      <b className="adr-h">{t("Dirección de envío", "Shipping address")}</b>
      <label className="adr-same"><input key={resets} ref={box} type="checkbox" name="shipSame" value="1" checked={eq} onChange={(e) => setEq(e.target.checked)} /> <span>{t("Igual a la de facturación", "Same as billing")}</span></label>
      {eq
        ? <span className="src">{t("La mercancía se envía a la dirección de facturación. Si va a otro lugar, quita la marca y escribe la dirección de envío.", "The goods are shipped to the billing address. If they go elsewhere, untick the box and type the shipping address.")}</span>
        : <PlaceBoxes lang={lang} prefix="ship" value={shipping} need={need} />}
    </>
  );
}

/** Billing address, then shipping address with its "same as billing" box. */
export function AddressFields({ lang, billing, shipping, same = true, need = false }: { lang: Lang; billing?: Place | null; shipping?: Place | null; same?: boolean; need?: boolean }) {
  const t = (es: string, en: string) => (lang === "EN" ? en : es);
  return (
    <div className="adr">
      <b className="adr-h">{t("Dirección de facturación", "Billing address")}</b>
      <PlaceBoxes lang={lang} prefix="bill" value={billing} need={need} />
      <ShippingBlock lang={lang} shipping={shipping} same={same} need={need} />
    </div>
  );
}
