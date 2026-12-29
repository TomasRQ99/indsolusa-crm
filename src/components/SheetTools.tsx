"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DhlBlock } from "@/lib/dhl-store";
import type { DutyDefaults, DutyValues, DutyView } from "@/lib/duty-check";
import type { PriceBlock } from "@/lib/price-study";
import type { ToolKey, ToolStatus } from "@/lib/sheet-tools";
import { DhlCalc } from "./DhlCalc";
import { DutyCheck } from "./DutyCheck";
import { GuideWhy } from "./GuideWhy";
import { PriceStudy } from "./PriceStudy";

// «Herramientas» of the cost sheet (owner, 2026-12-29): "having a DHL cotizador, a taxes calculator and a new market
// verifier may be clunky and take extra space, so let's make it a slide that comes from the right and can be hidden,
// and it comes with the 3 options which manually must be expanded into the tool".
//
// The panel is drawn INSIDE the sheet's form (it is only placed at the side of the window), because each tool
// reads the sheet's boxes and writes its answer in them. Nothing in it has a `name`: it is not part of what the
// sheet saves. The tools stay alive while the panel is hidden, so a research keeps running and the tab says when it
// is ready; a tool that is not in view is switched off as a group (fieldset disabled), so its boxes can never stop
// the sheet from being saved.

const ORDER: ToolKey[] = ["dhl", "duty", "price"];
/** The buttons inside each tool that the on-screen guide names (Spanish, as the Guía de campo writes them). */
const INSIDE: Record<ToolKey, string[]> = {
  dhl: ["+ Agregar caja", "Calcular DHL", "Aplicar al liquidador"],
  duty: ["Calcular con IA", "Usar esta tasa"],
  price: ["Investigar con IA", "Ajustar la Eságara a este precio"],
};
const HASH: Record<string, ToolKey> = { "#calculadora-dhl": "dhl", "#impuestos-ia": "duty", "#precio-mercado": "price" };

export function SheetTools({ lang, dealId, quoteId, saveLabel, canSettings, dhl, duty, price }: {
  lang: "ES" | "EN"; dealId: string; quoteId?: string | null;
  /** The name of the sheet's save button. */
  saveLabel: string; canSettings: boolean;
  dhl: DhlBlock | null;
  duty: { values: DutyValues; last: DutyView | null; defaults: DutyDefaults } | null;
  price: PriceBlock | null;
}) {
  const t = (es: string, en: string) => (lang === "EN" ? en : es);
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  /** The panel is in view. */
  const [shown, setShown] = useState(false);
  /** The tool that is expanded (one at a time). */
  const [open, setOpen] = useState<ToolKey | null>(null);
  const [status, setStatus] = useState<Partial<Record<ToolKey, ToolStatus>>>({});
  /** Tools that finished while nobody was looking at them. */
  const [fresh, setFresh] = useState<Partial<Record<ToolKey, boolean>>>({});
  /** The sheet is on screen: the tab at the edge of the window is only offered then. */
  const [near, setNear] = useState(false);
  const look = useRef({ shown, open });
  look.current = { shown, open };

  const has: Record<ToolKey, boolean> = { dhl: !!dhl, duty: !!duty, price: !!price };
  const tools = ORDER.filter((k) => has[k]);

  const show = useCallback((k?: ToolKey | null) => {
    setShown(true);
    if (k) { setOpen(k); setFresh((f) => ({ ...f, [k]: false })); }
    // Once it is in view, the tool asked for is brought to the top of the panel.
    window.setTimeout(() => {
      const el = k ? panel.current?.querySelector<HTMLElement>(`[data-tool="${k}"]`) : null;
      if (el) el.scrollIntoView({ block: "start" });
      panel.current?.focus({ preventScroll: true });
    }, 30);
  }, []);
  const toggle = (k: ToolKey) => {
    setOpen((o) => (o === k ? null : k));
    setFresh((f) => ({ ...f, [k]: false }));
  };

  // A tool tells what it is doing: shown on its row, and on the tab while the panel is hidden.
  const last = useRef<Partial<Record<ToolKey, ToolStatus>>>({});
  const report = useCallback((k: ToolKey) => (s: ToolStatus) => {
    const was = last.current[k];
    if (was?.tone === s?.tone && was?.text === s?.text) return;
    last.current[k] = s;
    if (was?.tone === "run" && s && s.tone !== "run" && !(look.current.shown && look.current.open === k)) setFresh((f) => ({ ...f, [k]: true }));
    setStatus((old) => ({ ...old, [k]: s }));
  }, []);
  const reportDhl = useRef(report("dhl")).current, reportDuty = useRef(report("duty")).current, reportPrice = useRef(report("price")).current;

  useEffect(() => {
    const form = root.current?.closest("form");
    if (!form) return;
    // A link on the sheet («Calcular con DHL», «Calcular con IA», «Investigar el precio de mercado») opens its tool.
    const onClick = (e: Event) => {
      const b = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-sheet-tool]");
      const k = b?.dataset.sheetTool as ToolKey | undefined;
      if (!b || !k || !form.contains(b)) return;
      e.preventDefault();
      show(k);
    };
    form.addEventListener("click", onClick);
    const io = new IntersectionObserver((es) => setNear(es.some((x) => x.isIntersecting)));
    io.observe(form);
    // An address that points at a tool opens the panel on it.
    const k = HASH[window.location.hash];
    if (k) show(k);
    return () => { form.removeEventListener("click", onClick); io.disconnect(); };
  }, [show]);

  if (!tools.length) return null;

  const meta: Record<ToolKey, { title: string; hint: string; ai: boolean }> = {
    dhl: { title: t("Calculadora DHL", "DHL calculator"), hint: t("Calcula lo que cobra DHL con las tarifas de nuestro contrato y lo pasa a la fila «Envío».", "Works out what DHL charges with our contract rates and passes it to the “Shipping” row."), ai: false },
    duty: { title: t("Calcular impuestos con IA", "Calculate taxes with AI"), hint: t("La IA busca el arancel entre los dos países; eliges una opción y pasa a la fila «Impuestos».", "The AI looks up the duty between the two countries; you pick an option and it goes to the “Taxes” row."), ai: true },
    price: { title: t("Investigar el precio de mercado", "Research the market price"), hint: t("La IA busca a cuánto se vende la pieza, te propone a qué precio apuntar y ajusta la Eságara si quieres.", "The AI looks up what the piece sells for, proposes a price to aim for and sets the Eságara if you want."), ai: true },
  };
  const working = tools.some((k) => status[k]?.tone === "run");
  const ready = tools.filter((k) => fresh[k]).length;
  const names = tools.map((k) => meta[k].title).join(" · ");

  return (
    <div ref={root} className="stl" id="herramientas">
      <div className="stl-bar">
        <span className="stl-bar-t"><b>{t("Herramientas de la hoja", "Sheet tools")}</b><span className="src">{names}. {t("Se abren en un panel a la derecha, que puedes ocultar cuando quieras.", "They open in a panel on the right, which you can hide whenever you want.")}</span></span>
        <button type="button" className="btn secondary sm" onClick={() => (shown ? setShown(false) : show())} aria-expanded={shown} aria-controls="herramientas-panel">{shown ? t("Ocultar herramientas", "Hide tools") : t("Abrir herramientas", "Open tools")}</button>
        {/* For the on-screen guide: a step that names a button of a tool that is not open says where it is. */}
        {tools.filter((k) => !(shown && open === k)).flatMap((k) => INSIDE[k].map((b) => (
          <GuideWhy key={b} button={b}>{t(`«${b}» está dentro de «${meta[k].title}», en el panel «Herramientas»: abre primero esa herramienta.`, `“${b}” is inside “${meta[k].title}”, in the “Tools” panel: open that tool first.`)}</GuideWhy>
        )))}
      </div>

      {!shown && near && (
        <button type="button" className="stl-tab" onClick={() => show()} aria-expanded={false} aria-controls="herramientas-panel" title={t("Abrir las herramientas de la hoja de costos", "Open the cost sheet's tools")}>
          <span>{t("Herramientas", "Tools")}</span>
          {working ? <i className="stl-dot is-run" aria-label={t("trabajando", "working")} /> : ready > 0 ? <i className="stl-dot is-done" aria-label={t("hay un resultado listo", "a result is ready")} /> : null}
        </button>
      )}

      <aside ref={panel} id="herramientas-panel" className={`stl-panel${shown ? " on" : ""}`} aria-label={t("Herramientas de la hoja de costos", "Cost sheet tools")} aria-hidden={!shown} inert={!shown} tabIndex={-1}>
        <div className="stl-head">
          <div>
            <b>{t("Herramientas", "Tools")}</b>
            <span className="src">{t(`Abre la que necesites. Nada pasa a la hoja hasta que tú lo pidas, y la hoja se guarda con «${saveLabel}».`, `Open the one you need. Nothing goes to the sheet until you ask for it, and the sheet is saved with “${saveLabel}”.`)}</span>
          </div>
          <button type="button" className="stl-x" onClick={() => setShown(false)} aria-label={t("Ocultar el panel de herramientas", "Hide the tools panel")} title={t("Ocultar", "Hide")}>×</button>
        </div>
        <div className="stl-body">
          {tools.map((k) => {
            const on = open === k;
            const st = status[k];
            return (
              <section key={k} className={`stl-tool${on ? " open" : ""}${meta[k].ai ? " ai" : ""}`} data-tool={k}>
                <button type="button" className="stl-opt" onClick={() => toggle(k)} aria-expanded={on} data-guide-name={meta[k].title}>
                  <span className="stl-ic" aria-hidden>{meta[k].ai ? "✦" : "▦"}</span>
                  <span className="stl-t">
                    <b>{meta[k].title}</b>
                    <small>{meta[k].hint}</small>
                    {st && <small className={`stl-st is-${st.tone}`}>{st.tone === "run" && <i className="stl-dot is-run" aria-hidden />}{fresh[k] ? `${t("Listo", "Ready")} · ` : ""}{st.text}</small>}
                  </span>
                  <span className="stl-go">{on ? t("Cerrar", "Close") : t("Abrir", "Open")}</span>
                </button>
                <fieldset className="stl-in" hidden={!on} disabled={!(shown && on)}>
                  {k === "dhl" && dhl && <DhlCalc lang={lang} dealId={dealId} quoteId={quoteId} block={dhl} saveLabel={saveLabel} canSettings={canSettings} embedded onStatus={reportDhl} />}
                  {k === "duty" && duty && <DutyCheck lang={lang} dealId={dealId} quoteId={quoteId} values={duty.values} last={duty.last} defaults={duty.defaults} saveLabel={saveLabel} embedded onStatus={reportDuty} />}
                  {k === "price" && price && <PriceStudy lang={lang} dealId={dealId} quoteId={quoteId} block={price} saveLabel={saveLabel} embedded onStatus={reportPrice} />}
                </fieldset>
              </section>
            );
          })}
        </div>
      </aside>
    </div>
  );
}
